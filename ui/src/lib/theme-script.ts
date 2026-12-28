/* The theme's storage key and head script: no React, so the server-rendered layout can import them. */

export const THEME_KEY = "dartsy-theme";

/** Matches while the device itself is in dark mode. */
export const DEVICE_IS_DARK = "(prefers-color-scheme: dark)";

/**
 * Run in the page's head, before it's drawn, so a dark page doesn't flash light first. The theme is the one chosen with
 * Dartsy's own switch or, until there's a choice, the device's, which it follows if that changes while the page is open
 * (at sunset, say). A string, as the layout puts it in an inline script (with the CSP nonce). Storage can be refused (a
 * private window, say): then it's the device's.
 */
export const THEME_SCRIPT = `(function(){
var device=matchMedia("${DEVICE_IS_DARK}"),root=document.documentElement;
function apply(){
var chosen=null;
try{chosen=localStorage.getItem("${THEME_KEY}")}catch(e){}
var dark=chosen?chosen==="dark":device.matches;
root.classList.toggle("dark",dark);
root.style.colorScheme=dark?"dark":"light";
}
apply();
device.addEventListener("change",apply);
})()`;
