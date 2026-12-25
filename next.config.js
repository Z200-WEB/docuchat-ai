/** @type {import('next').NextConfig} */
module.exports = {
  webpack: (config) => {
    // pdfjs-dist only needs "canvas" when it runs in Node
    config.resolve.alias.canvas = false;
    return config;
  },
};
