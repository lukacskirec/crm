import "mapbox-gl/dist/mapbox-gl.css";
import "./globals.css";
import LocationSharer from "@/components/LocationSharer";
import QuoteCelebrator from "@/components/QuoteCelebrator";

export const metadata = {
  title: { default: "Crewly", template: "%s · Crewly" },
  description: "Crewly: run your crew, jobs, customers and money in one app.",
  applicationName: "Crewly",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Crewly" },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0B1220",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        {children}
        <LocationSharer />
        <QuoteCelebrator />
      </body>
    </html>
  );
}
