// Niantic Labs spz v3.0.0 (5bf2945de1a003cee07133b1e495fe9c6ffdc7e7).
// Keep the Gaussian attributes and convert RUB to the conventional 3DGS PLY axes.
#include "load-spz.h"
#include <fstream>
#include <string>

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    try {
        spz::UnpackOptions read;
        read.to = spz::CoordinateSystem::RUB;
        const auto cloud = spz::loadSpz(std::string(argv[1]),read);
        if (cloud.numPoints <= 0) return 2;
        spz::PackOptions write;
        write.from = read.to;
        if (!spz::saveSplatToPly(cloud,write,argv[2])) return 3;
        // Verify the payload length before publishing, including disk-full failures.
        std::ifstream file(argv[2],std::ios::binary);
        std::string line;
        while (std::getline(file,line) && line != "end_header") {}
        if (!file) return 4;
        const auto header = file.tellg();
        file.seekg(0,std::ios::end);
        const auto floats = 17LL * cloud.numPoints + cloud.sh.size();
        return file.tellg()-header == std::streamoff(floats*sizeof(float)) ? 0 : 5;
    } catch (...) { return 6; }
}
