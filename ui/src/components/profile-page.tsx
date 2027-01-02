
"use client";

import { useRef } from 'react';
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import DarkModeSwitch from "@/components/dark-mode-switch";
import Link from "next/link";
import AccessibilityLink from "@/components/accessibility-link";
import ContactLink from "@/components/contact-link";
import PrivacyLink from "@/components/privacy-link";
import DeleteAccount from "@/components/delete-account";
import TermsLink from "@/components/terms-link";
import TournamentEmailsSwitch from "@/components/tournament-emails-switch";
import ScreenHeading from "@/components/screen-heading";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectSeparator } from "@/components/ui/select";
import type { PlayerProfile } from "@/hooks/use-game";
import { GUIDES_PATH } from "@/lib/guides";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import { PRIORITY_COUNTRIES, OTHER_COUNTRIES } from "@/lib/countries";
import { ArrowLeft, User, X } from "lucide-react";

interface ProfilePageProps {
    profile: PlayerProfile;
    setProfile: (profile: PlayerProfile) => void;
    /** Called with the profile to save: its name trimmed, never empty. */
    onSave: (profile: PlayerProfile) => void;
    onCancel: () => void;
    /** Turns tournament emails on or off, and saves that. */
    onTournamentEmails: (isOn: boolean) => Promise<void>;
    /** Deletes the player's account. Returns whether it worked. */
    onDeleteAccount: () => Promise<boolean>;
}

export default function ProfilePage({ profile, setProfile, onSave, onCancel, onTournamentEmails, onDeleteAccount }: ProfilePageProps) {
  const nameInputRef = useRef<HTMLInputElement>(null);
  const trimmedName = profile.name.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Never empty: Save is disabled until it isn't, and a form whose submit button is disabled can't be submitted.
    onSave({ ...profile, name: trimmedName });
  };

  const clearName = () => {
    setProfile({ ...profile, name: '' });
    nameInputRef.current?.focus();
  };

  return (
    // One screen high: the form scrolls.
    <main className="flex h-[100dvh] w-full flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ScreenHeading icon={User} title="Profile">
            <Button onClick={onCancel} variant="outline" size="icon" className="h-12 w-12 shrink-0">
              <ArrowLeft className="h-6 w-6" />
              <span className="sr-only">Back</span>
            </Button>
          </ScreenHeading>
          <CardContent className="px-4 pb-6 sm:px-6">
            <form onSubmit={handleSubmit} className="space-y-6 sm:space-y-8">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-lg">Player Name</Label>
                <div className="relative">
                  <Input
                    id="name"
                    ref={nameInputRef}
                    value={profile.name}
                    onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                    {...NAME_INPUT_PROPS}
                    enterKeyHint="done"
                    className="h-14 text-2xl pr-10"
                  />
                  {profile.name && (
                    <Button
                      type="button"
                      variant="ghost" 
                      size="icon" 
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10"
                      onClick={clearName}
                      aria-label="Clear player name"
                    >
                      <X className="h-6 w-6" />
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="location" className="text-lg">Location</Label>
                <Select
                  value={profile.location}
                  onValueChange={(value) => setProfile({ ...profile, location: value })}
                >
                  <SelectTrigger id="location" className="h-14 text-2xl">
                    <SelectValue placeholder="Select a country" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="h-12 text-lg">None</SelectItem>
                    {PRIORITY_COUNTRIES.map((country) => (
                      <SelectItem key={country.code} value={country.code} className="h-12 text-lg">
                        {country.flag} {country.name}
                      </SelectItem>
                    ))}
                    <SelectSeparator />
                    {OTHER_COUNTRIES.map((country) => (
                      <SelectItem key={country.code} value={country.code} className="h-12 text-lg">
                        {country.flag} {country.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="submit" disabled={!trimmedName} className="w-full h-14 text-lg">Save Profile</Button>
            </form>
            {/* Outside the form, as both change straight away. */}
            <TournamentEmailsSwitch isOn={profile.tournamentEmails} onChange={onTournamentEmails} />
            {/* Kept on this device, not with the profile. */}
            <DarkModeSwitch id="darkMode" className="mt-4 rounded-md border p-4" />
            <DeleteAccount onDelete={onDeleteAccount} />
            <div className="mt-4 text-center">
              <Link href={GUIDES_PATH} className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground underline underline-offset-4">
                Guides
              </Link>
              <ContactLink />
              <PrivacyLink />
              <TermsLink />
              <AccessibilityLink />
            </div>
          </CardContent>
        </div>

      </Card>
    </main>
  );
}
