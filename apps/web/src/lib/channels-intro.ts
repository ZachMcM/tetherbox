export interface ChannelsIntroInput {
  hasBot: boolean;
  integrationsVisited: boolean;
  channelsIntroSeen: boolean;
  channelCount: number | undefined;
}

export function channelsIntroQueryEnabled({
  hasBot,
  integrationsVisited,
  channelsIntroSeen,
}: Omit<ChannelsIntroInput, "channelCount">): boolean {
  return hasBot && integrationsVisited && !channelsIntroSeen;
}

/** Offer channels once, after the integrations intro, and only while nothing is connected yet. */
export function shouldOfferChannelsIntro(input: ChannelsIntroInput): boolean {
  return channelsIntroQueryEnabled(input) && input.channelCount === 0;
}
