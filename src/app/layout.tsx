import type { Metadata, Viewport } from "next";
import { Archivo, Yeseva_One } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin", "latin-ext"] });
const yeseva = Yeseva_One({ variable: "--font-yeseva", weight: "400", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { default: "Twiggy Genie", template: "%s | Twiggy Genie" },
  description: "Tell Genie what you want to eat. It checks your allergies and budget, fills the cart, and orders only after you say yes.",
};

export const viewport: Viewport = { themeColor: "#fbf9f6" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${archivo.variable} ${yeseva.variable}`}>
      <body>{children}</body>
    </html>
  );
}
