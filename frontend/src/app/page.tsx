import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "Team Infinity · Finance Portal",
  description:
    "The private finance workspace of Team Infinity, Bahria University Islamabad.",
};

export default function Home() {
  return <LandingPage />;
}
