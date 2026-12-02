import { Hero } from "@/components/hero";
import { Closing } from "@/components/sections/closing";
import { Extras } from "@/components/sections/extras";
import { Install } from "@/components/sections/install";
import { IntegrationsStrip } from "@/components/sections/integrations-strip";
import { Pillars } from "@/components/sections/pillars";
import { Profiles } from "@/components/sections/profiles";
import { Security } from "@/components/sections/security";
import { Triggers } from "@/components/sections/triggers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <IntegrationsStrip />
        <Pillars />
        <Profiles />
        <Security />
        <Triggers />
        <Extras />
        <Install />
        <Closing />
      </main>
      <SiteFooter />
    </>
  );
}
