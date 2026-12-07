import type { NotchApi } from "./index";

declare global {
  interface Window {
    notch: NotchApi;
  }
}

export {};
