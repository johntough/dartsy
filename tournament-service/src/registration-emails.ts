import { z } from 'zod';
import type { StoredTournament } from './tournament-bracket';
import { type Registration, registrationsOf, reservesOf } from './tournament-registrations';

/*
 * Who to email after a change to who has registered for a tournament (spec: tournament-registration, D26), worked out from
 * the lists before and after it, so that no change can move someone without them hearing. Pure.
 */

/**
 * A message on the queue, and so what the function that sends the email is told. The player is their account's subject:
 * that function alone looks up their address, which is never in here (D28).
 */
export const RegistrationEmailSchema = z.object({
  /**
   * - registered: has a place.
   * - reserve: waiting for one, at `position`.
   * - place: has one, from the reserve list.
   * - removed: taken off by whoever runs it.
   */
  kind: z.enum(['registered', 'reserve', 'place', 'removed']),
  subject: z.string(),
  /** In this tournament, which may not be their profile's. */
  name: z.string(),
  /** A reserve's place in the list, from 1. */
  position: z.number().optional(),
  tournamentId: z.string(),
  tournamentName: z.string(),
  venueName: z.string(),
  startsAt: z.string(),
});

export type RegistrationEmail = z.infer<typeof RegistrationEmailSchema>;

/**
 * The emails for one change. `actor` made it: they aren't told that they've taken themselves off. Nobody is told that
 * they've been confirmed, as they're at the venue.
 */
export function emailsFor(before: StoredTournament, after: StoredTournament, actor: string): RegistrationEmail[] {
  const { tournamentId, name: tournamentName, venueName, startsAt } = after;
  const email = (kind: RegistrationEmail['kind'], { subject, name }: Registration, position?: number): RegistrationEmail => ({
    kind,
    subject,
    name,
    position,
    tournamentId,
    tournamentName,
    venueName,
    startsAt,
  });

  const was = new Map(registrationsOf(before).map((registration) => [registration.registrationId, registration.state]));
  const is = new Set(registrationsOf(after).map(({ registrationId }) => registrationId));
  const reserves = reservesOf(after);
  const told = registrationsOf(after).flatMap((registration) => {
    const { registrationId, state } = registration;
    const previous = was.get(registrationId);
    if (previous === undefined) {
      return state === 'reserve' ? email('reserve', registration, reserves.indexOf(registration) + 1) : email('registered', registration);
    }
    return previous === 'reserve' && state === 'registered' ? email('place', registration) : [];
  });
  const gone = registrationsOf(before).filter(({ registrationId, subject }) => !is.has(registrationId) && subject !== actor);
  return [...told, ...gone.map((registration) => email('removed', registration))];
}

/** Told of every change to who has registered, once it's saved. Never throws: the change stands either way (D27). */
export interface RegistrationNotifier {
  changed(before: StoredTournament, after: StoredTournament, actor: string): Promise<void>;
}

export const NO_NOTIFIER: RegistrationNotifier = { changed: async () => {} };
