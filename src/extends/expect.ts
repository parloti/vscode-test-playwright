import { expect as playwrightExpect } from "@playwright/test";

const expectWrapper = Object.assign(
  (...arguments_: Parameters<typeof playwrightExpect>) =>
    playwrightExpect(...arguments_),
  playwrightExpect,
);

export const expect = expectWrapper as typeof playwrightExpect;
