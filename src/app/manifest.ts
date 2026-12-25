import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GuruKhojo — Local Tutor Discovery",
    short_name: "GuruKhojo",
    description:
      "Find local tutors in Nagpur and Amravati by subject, class, and area. No login required to browse.",
    start_url: "/",
    display: "standalone",
    background_color: "#fdfaf7",
    theme_color: "#b84400",
    icons: [
      {
        src: "/logo.png",
        sizes: "any",
        type: "image/png",
      },
      {
        src: "/favicon.ico",
        sizes: "32x32",
        type: "image/x-icon",
      },
    ],
  };
}
