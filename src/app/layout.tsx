import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/ServiceWorker";
import { Toaster } from "@/components/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MessMate", template: "%s · MessMate" },
  description: "Meals, market duty, expenses and month-end accounts for a shared mess.",
  applicationName: "MessMate",
  appleWebApp: { capable: true, title: "MessMate" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#047857",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">
        <Toaster>{children}</Toaster>
        <ServiceWorker />
      </body>
    </html>
  );
}
