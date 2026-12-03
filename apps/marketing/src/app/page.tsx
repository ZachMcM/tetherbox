import { Hero } from "@/components/hero";
import { Closing } from "@/components/sections/closing";
import { Compare } from "@/components/sections/compare";
import { Extend } from "@/components/sections/extend";
import { IntegrationsStrip } from "@/components/sections/integrations-strip";
import { Pillars } from "@/components/sections/pillars";
import { Profiles } from "@/components/sections/profiles";
import { Security } from "@/components/sections/security";
import { Triggers } from "@/components/sections/triggers";
import { Vm } from "@/components/sections/vm";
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
        <Triggers />
        <Security />
        <Compare />
        <Extend />
        <Vm />
        <Closing />
      </main>
      <SiteFooter />
    </>
  );
}
