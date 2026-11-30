import type { Metadata } from "next";
import "./globals.css";
import { HuddlePilotProvider } from "@/components/HuddlePilotProvider";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "HuddlePilot – Voice-Powered AI Workplace Agent",
  description:
    "Convert multilingual meetings into employee-specific tasks, achievable daily and weekly planners, and proactive voice reminders.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <HuddlePilotProvider>
          <AppShell>{children}</AppShell>
        </HuddlePilotProvider>
      </body>
    </html>
  );
}
