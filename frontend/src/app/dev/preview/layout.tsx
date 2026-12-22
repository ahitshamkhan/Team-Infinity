import { ThemeProvider } from "@/components/finance/theme-provider";
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}
