import { emailHtml } from './email-html';
import type { RegistrationEmail } from './registration-emails';

/*
 * What each email says (spec: tournament-registration, D26, D29), as HTML and as plain text: the tournament, its venue and start, a
 * link to its page, and one to the switch that stops them. Pure.
 */

export interface EmailText {
  subject: string;
  text: string;
  html: string;
}

/** Dartsy is for UK clubs, and the function runs in UTC. */
const START = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const ARRIVING = 'When you arrive, inform the tournament director, so they can confirm your entry before the draw.';

const WORDING: Record<RegistrationEmail['kind'], (email: RegistrationEmail) => { heading: string; subject: string; opening: string; next: string }> = {
  registered: ({ tournamentName, name }) => ({
    heading: "You're registered",
    subject: `You're registered for ${tournamentName}`,
    opening: `You're registered for ${tournamentName} as ${name}.`,
    next: `${ARRIVING} If you can't play, please withdraw on the tournament's page, so someone else can.`,
  }),
  reserve: ({ tournamentName, name, position }) => ({
    heading: "You're on the reserve list",
    subject: `You're on the reserve list for ${tournamentName}`,
    opening: `${tournamentName} is full, so you're number ${position} on its reserve list, as ${name}.`,
    next: "We'll email you if you get a place. You can see where you are on the list, or withdraw, on the tournament's page.",
  }),
  place: ({ tournamentName, name }) => ({
    heading: 'You have a place',
    subject: `You have a place in ${tournamentName}`,
    opening: `A place has come free, so you're now registered for ${tournamentName} as ${name}.`,
    next: ARRIVING,
  }),
  removed: ({ tournamentName, name }) => ({
    heading: "You've been taken off the list",
    subject: `You've been taken off the list for ${tournamentName}`,
    opening: `The tournament director has taken you off the list for ${tournamentName}. You were down as ${name}.`,
    next: "If you think that's a mistake, please speak to them.",
  }),
};

export function emailText(email: RegistrationEmail, appUrl: string): EmailText {
  const { tournamentName, venueName } = email;
  const { heading, subject, opening, next } = WORDING[email.kind](email);
  const start = START.format(new Date(email.startsAt));
  const tournamentUrl = `${appUrl}/tournament?id=${email.tournamentId}`;
  const profileUrl = `${appUrl}/profile`;
  const text = [
    opening,
    `Venue: ${venueName}\nStarts: ${start}`,
    next,
    `View the tournament:\n${tournamentUrl}`,
    `--\nYou're getting this because you registered for this tournament. To stop these emails, turn off "Tournament emails" on your profile:\n${profileUrl}`,
  ].join('\n\n');
  const html = emailHtml({ heading, opening, next, tournamentName, venueName, start, tournamentUrl, profileUrl, logoUrl: `${appUrl}/images/email-logo.png` });
  return { subject, text, html };
}
