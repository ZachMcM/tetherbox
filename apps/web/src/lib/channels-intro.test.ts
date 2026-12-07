/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldOfferChannelsIntro, type ChannelsIntroInput } from "./channels-intro.ts";

const ready: ChannelsIntroInput = {
  hasBot: true,
  integrationsVisited: true,
  channelsIntroSeen: false,
  channelCount: 0,
};

describe("shouldOfferChannelsIntro", () => {
  it("offers channels after the integrations intro when none are connected", () => {
    assert.equal(shouldOfferChannelsIntro(ready), true);
  });

  it("waits for the integrations intro to be dismissed", () => {
    assert.equal(shouldOfferChannelsIntro({ ...ready, integrationsVisited: false }), false);
  });

  it("waits until a bot exists", () => {
    assert.equal(shouldOfferChannelsIntro({ ...ready, hasBot: false }), false);
  });

  it("stays hidden once skipped or finished", () => {
    assert.equal(shouldOfferChannelsIntro({ ...ready, channelsIntroSeen: true }), false);
  });

  it("stays hidden when a channel is already connected", () => {
    assert.equal(shouldOfferChannelsIntro({ ...ready, channelCount: 1 }), false);
  });

  it("waits for the channel list to load", () => {
    assert.equal(shouldOfferChannelsIntro({ ...ready, channelCount: undefined }), false);
  });
});
