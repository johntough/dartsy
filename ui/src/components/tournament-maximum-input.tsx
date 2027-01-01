import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { playerLimits, readMaximum } from "@/lib/tournament-players";

interface TournamentMaximumInputProps {
  /** As it's typed: `readMaximum` says whether it's a number it can be. */
  value: string;
  onChange: (value: string) => void;
  /** The lowest it can be, if places have been taken. */
  lowest?: number;
}

const { fewest, most } = playerLimits(false);

/** The most players a knockout can have (spec: tournament-registration, D13): typed, as it can be anything from 4 to 512. */
export default function TournamentMaximumInput({ value, onChange, lowest = fewest }: TournamentMaximumInputProps) {
  const isWrong = readMaximum(value, lowest, most) === null;
  return (
    <div className="space-y-2">
      <Label htmlFor="maxPlayers" className="text-lg">
        Maximum players
      </Label>
      <Input
        id="maxPlayers"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="numeric"
        maxLength={3}
        autoComplete="off"
        aria-invalid={isWrong}
        aria-describedby="maxPlayersNote"
        className="h-14 w-28 text-xl"
      />
      <p id="maxPlayersNote" aria-live="polite" className={isWrong ? "text-sm text-red-700 dark:text-red-300" : "text-sm text-muted-foreground"}>
        {isWrong ? `Choose a number from ${lowest} to ${most}.` : `From ${lowest} to ${most}. Fewer can play.`}
        {lowest > fewest && " It can't go below the places already taken."}
      </p>
    </div>
  );
}
