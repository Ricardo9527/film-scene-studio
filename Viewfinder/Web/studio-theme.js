// Viewer palette, kept in step with Mac/StudioTheme.swift.
// Graphite neutrals plus three functional colours: select (selected), tally (generating), go (primary).
export const studio = {
  surround: 0x141415,   // Behind the image, matches StudioTheme.surround
  startFloor: 0x111112, // Empty start viewfinder
  startGrid: 0x3a3a3d,  // Ground grid lines on the start viewfinder
  splat: 0x0e0e0f,      // Behind a Gaussian scene
  outline: 0xd6d6d8,    // Camera frustums and markers at rest
  hover: 0xffffff,
  select: 0xf2c230,
  tally: 0xff3b30,
  path: 0x9a9aa0,       // Video path line at rest
};

/// CSS form of a palette entry, optionally with alpha 0–1.
export function css(value, alpha = 1) {
  const hex = '#' + value.toString(16).padStart(6, '0');
  return alpha >= 1 ? hex : hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
}

// Transform handles: axis hues follow the X/Y/Z convention of 3D tools, nothing else uses them.
export const handles = {
  axes: ['#ff5c74', '#3bf0b8', '#3dc5ff'],
  axesHot: ['#ff98ac', '#87ffda', '#8cdaff'],
  free: '#c4c4ca',
  hot: '#ffffff',
  shadow: '#000000b0',
  region: '#e6e7eb',        // Focus-region box edges and handles
  regionDim: '#e6e7ebb0',
  regionFace: '#fafbffae',
  label: '#000000b0',       // Backing behind path numbers
};
