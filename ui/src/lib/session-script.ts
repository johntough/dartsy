/* The session head script: no React, so the server-rendered layout can import it. */

/** On <html> while someone may be signed in: globals.css's `returning` variant. */
export const RETURNING_CLASS = "returning";

/**
 * Run in the page's head, before it's drawn. The server can't know who's signed in (tokens are only in the browser), so it
 * sends the welcome page, which visitors and search engines should have at once. This marks a browser that has a stored
 * session, or is just back from signing in, for the home page to show the logo instead until it's known. Storage can be
 * refused (a private window, say): then nobody's signed in.
 */
export const SESSION_SCRIPT = `(function(){
var returning=/[?&]code=/.test(location.search);
try{for(var i=0;i<localStorage.length;i++)if(/^CognitoIdentityServiceProvider\\..+\\.LastAuthUser$/.test(localStorage.key(i)))returning=true}catch(e){}
if(returning)document.documentElement.classList.add("${RETURNING_CLASS}");
})()`;
