export const THEME_KEY = "aureon.theme";

/** Runs before first paint so a saved dark theme never flashes light. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;
