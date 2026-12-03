import type { IdeaPillsApi } from "../../preload/index";

declare global {
  interface Window {
    ideaPills: IdeaPillsApi;
  }
}

export {};
