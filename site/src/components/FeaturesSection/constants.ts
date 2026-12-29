import { Feature } from "./types";

export const FEATURES: Feature[] = [
  {
    title: "Fast",
    description:
      "ES Check quickly scans JavaScript files for compatibility with your target ECMAScript version.",
    slug: "performance",
  },
  {
    title: "Version Specific",
    description:
      "Pass an ES version, choose browsers with Browserslist, or use --checkNode for a Node.js version.",
    slug: "options",
  },
  {
    title: "CI/CD Ready",
    description:
      "Run ES Check in your build pipeline to catch compatibility issues before production.",
    slug: "ci-integration",
  },
  {
    title: "Flexible Configuration",
    description:
      "Configure ES Check with CLI arguments or configuration files to suit your project.",
    slug: "configuration",
  },
  {
    title: "Browserslist Support",
    description:
      "Add --checkFeatures to catch known support gaps in the browser versions from your Browserslist config.",
    slug: "browserslist",
  },
  {
    title: "Detailed Error Outputs",
    description:
      "ES Check reports error locations and descriptions to help you find and fix compatibility issues.",
    slug: "debugging",
  },
];
