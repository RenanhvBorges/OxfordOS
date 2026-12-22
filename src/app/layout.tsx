import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fontes servidas do repositório (src/app/fonts, licença OFL ao lado). Com
// `next/font/google` o build baixava os arquivos do Google: uma falha de rede
// derrubava o deploy, depois de a migração já ter rodado.
const manrope = localFont({
  src: "./fonts/manrope-latin-variavel.woff2",
  variable: "--font-manrope",
  weight: "300 800",
});

// Prata — serif de display da Oxford (títulos, números de destaque).
const prata = localFont({
  src: "./fonts/prata-latin-400.woff2",
  variable: "--font-prata",
  weight: "400",
  adjustFontFallback: "Times New Roman",
});

export const metadata: Metadata = {
  title: "OxfordOS",
  description: "Sistema de gestão interna da Oxford Soluções Digitais",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${manrope.variable} ${prata.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-paper text-ink-950 font-sans">
        {children}
      </body>
    </html>
  );
}
