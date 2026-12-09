import { Hero } from "@/components/sections/Hero";
import { Problem } from "@/components/sections/Problem";
import { States } from "@/components/sections/States";
import { Teleprompter } from "@/components/sections/Teleprompter";
import { Assistant } from "@/components/sections/Assistant";
import { Modes } from "@/components/sections/Modes";
import { Features } from "@/components/sections/Features";
import { Pricing } from "@/components/sections/Pricing";
import { Workflow } from "@/components/sections/Workflow";
import { Privacy } from "@/components/sections/Privacy";
import { FinalCTA } from "@/components/sections/FinalCTA";

export default function Home() {
  return (
    <main>
      <Hero />
      <Problem />
      <States />
      <Teleprompter />
      <Assistant />
      <Modes />
      <Features />
      <Workflow />
      <Privacy />
      <Pricing />
      <FinalCTA />
    </main>
  );
}
