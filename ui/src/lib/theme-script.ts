/* The theme's storage key and head script: no React, so the server-rendered layout can import them. */

export const THEME_KEY = "dartsy-theme";

/**
 * Run in the page's head, before it's drawn, so a dark page doesn't flash light first. A string, as the layout puts it
 * in an inline script (with the CSP nonce). Storage can be refused (a private window, say): the page stays light.
 */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark"){var e=document.documentElement;e.classList.add("dark");e.style.colorScheme="dark"}}catch(e){}`;
