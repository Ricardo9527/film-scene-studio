#!/usr/bin/env python3
"""Composite an aligned RGB PNG patch with FFmpeg and verify untouched pixels."""

import argparse
import os
from pathlib import Path
import struct
import subprocess
import tempfile


PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
COLOR_CHUNKS = {b"cHRM", b"gAMA", b"iCCP", b"sRGB", b"cICP", b"mDCv", b"cLLi"}


def read_png(path):
    data = path.read_bytes()
    if not data.startswith(PNG_SIGNATURE):
        raise ValueError(f"Expected a PNG: {path}")
    chunks = []
    position = len(PNG_SIGNATURE)
    while position + 12 <= len(data):
        length, kind = struct.unpack_from(">I4s", data, position)
        end = position + length + 12
        if end > len(data):
            break
        chunks.append((kind, data[position:end]))
        position = end
        if kind == b"IEND":
            break
    if not chunks or chunks[0][0] != b"IHDR" or chunks[-1][0] != b"IEND":
        raise ValueError(f"Incomplete PNG: {path}")
    width, height, depth, color = struct.unpack_from(">IIBB", chunks[0][1], 8)
    return width, height, depth, color, chunks


def require_png(path, expected_color):
    width, height, depth, color, chunks = read_png(path)
    if (depth, color) != (8, expected_color):
        kind = "RGB" if expected_color == 2 else "grayscale"
        raise ValueError(f"Expected an 8-bit {kind} PNG: {path}")
    if any(kind in {b"acTL", b"tRNS"} for kind, _ in chunks):
        raise ValueError(f"Use a static, opaque PNG: {path}")
    for kind, data in chunks:
        if kind == b"eXIf" and exif_orientation(data[8:-4]) != 1:
            raise ValueError(f"Bake the image orientation before compositing: {path}")
    return width, height, chunks


def exif_orientation(tiff):
    endian = {b"MM": ">", b"II": "<"}.get(tiff[:2])
    if endian is None or len(tiff) < 8:
        raise ValueError("Invalid PNG EXIF header")
    version, offset = struct.unpack_from(endian + "HI", tiff, 2)
    if version != 42 or offset + 2 > len(tiff):
        raise ValueError("Invalid PNG EXIF directory")
    count, = struct.unpack_from(endian + "H", tiff, offset)
    start = offset + 2
    if start + 12 * count > len(tiff):
        raise ValueError("Incomplete PNG EXIF directory")
    for index in range(start, start + 12 * count, 12):
        tag, kind, items = struct.unpack_from(endian + "HHI", tiff, index)
        if tag == 274:
            if (kind, items) != (3, 1):
                raise ValueError("Invalid PNG EXIF orientation")
            return struct.unpack_from(endian + "H", tiff, index + 8)[0]
    return 1


def raw_pixels(path, pixel_format):
    return subprocess.check_output([
        "ffmpeg", "-v", "error", "-nostdin", "-noautorotate", "-i", str(path),
        "-map", "0:v:0", "-frames:v", "1", "-pix_fmt", pixel_format,
        "-f", "rawvideo", "-",
    ])


def verify(base, result, mask, width, height, patch_width, patch_height, x, y):
    before = raw_pixels(base, "rgb24")
    after = raw_pixels(result, "rgb24")
    alpha = raw_pixels(mask, "gray")
    if len(before) != width * height * 3 or len(after) != len(before):
        raise ValueError("The exported image does not match the base dimensions")
    if len(alpha) != patch_width * patch_height or not any(alpha):
        raise ValueError("Mask is empty or its decoded size does not match the patch")
    if before == after:
        raise ValueError("Composite did not change any pixels")
    row_size = width * 3
    first = y * row_size
    last = (y + patch_height) * row_size
    if before[:first] != after[:first] or before[last:] != after[last:]:
        raise ValueError("Pixels changed outside the patch rows")
    for row in range(patch_height):
        row_start = first + row * row_size
        start = row_start + x * 3
        end = start + patch_width * 3
        row_end = row_start + row_size
        if before[row_start:start] != after[row_start:start] or before[end:row_end] != after[end:row_end]:
            raise ValueError("Pixels changed outside the patch columns")
        row_mask = alpha[row * patch_width:(row + 1) * patch_width]
        if 0 not in row_mask:
            continue
        for column, value in enumerate(row_mask):
            if value == 0:
                index = start + column * 3
                if before[index:index + 3] != after[index:index + 3]:
                    raise ValueError(f"Pixel changed outside the mask at {x + column},{y + row}")


def composite(args):
    width, height, base_chunks = require_png(args.base, 2)
    patch_width, patch_height, _ = require_png(args.patch, 2)
    mask_width, mask_height, _ = require_png(args.mask, 0)
    if (patch_width, patch_height) != (mask_width, mask_height):
        raise ValueError("Patch and mask must have the same dimensions")
    if (args.x < 0 or args.y < 0 or args.x + patch_width > width
            or args.y + patch_height > height):
        raise ValueError("The patch must fit inside the base")
    if args.out.suffix.lower() != ".png" or args.out.exists():
        raise ValueError("Choose a new .png result path")
    pad = f"pad={width}:{height}:{args.x}:{args.y}:color=black"
    graph = (
        "[0:v]format=gbrp[base];"
        f"[1:v]format=gbrp,{pad}[patch];"
        f"[2:v]format=gbrp,{pad}[mask];"
        "[base][patch][mask]maskedmerge,format=rgb24[out]"
    )
    with tempfile.TemporaryDirectory(prefix=".local-image-edit-", dir=args.out.parent) as work:
        intermediate = Path(work) / "merged.png"
        subprocess.run([
            "ffmpeg", "-v", "error", "-nostdin",
            "-noautorotate", "-i", str(args.base),
            "-noautorotate", "-i", str(args.patch),
            "-noautorotate", "-i", str(args.mask),
            "-filter_complex", graph, "-map", "[out]", "-frames:v", "1",
            "-update", "1", str(intermediate),
        ], check=True)
        _, _, _, _, result_chunks = read_png(intermediate)
        source_colors = [data for kind, data in base_chunks if kind in COLOR_CHUNKS]
        result = Path(work) / "verified.png"
        result.write_bytes(b"".join([
            PNG_SIGNATURE, result_chunks[0][1], *source_colors,
            *(data for kind, data in result_chunks[1:] if kind not in COLOR_CHUNKS),
        ]))
        verify(
            args.base, result, args.mask, width, height, patch_width,
            patch_height, args.x, args.y,
        )
        os.link(result, args.out)
    print(f"{args.out} | {width} x {height} | 0 changed pixels outside mask")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("base", "patch", "mask", "out"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    for name in ("x", "y"):
        parser.add_argument(f"--{name}", type=int, required=True)
    try:
        composite(parser.parse_args())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
