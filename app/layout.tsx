import "./globals.css";

export const metadata = {
  title: "The Bureau of Forwarded Doom",
  description: "Deleting one email, in the most complicated way that works. 12 Inngest primitives, 1 Grandma.",
};

// The inline script applies the saved theme before paint, so dark mode doesn't flash.
const themeScript = `try{var t=localStorage.getItem("doom:theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
