export const IS_MOBILE_GPU =
  typeof window !== "undefined" &&
  (Boolean(window.matchMedia?.("(pointer: coarse)").matches) ||
    window.innerWidth < 768);
