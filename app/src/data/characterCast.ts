export type FolioCharacterId = 'beret' | 'chef' | 'cheerleader';

export const ALL_CHARACTERS: readonly FolioCharacterId[] = ['beret', 'chef', 'cheerleader'];

export const CHARACTER_CATCHPHRASES: Record<FolioCharacterId, readonly string[]> = {
  beret: [
    'Delivering the manuscript…',
    'Polishing up some things…',
    'Walking it over to the editor…',
    'Checking the margins…',
    'Reading between the lines…',
    'Double-checking every chapter…',
    'Sorting through your story notes…',
    'Making sure the plot holds together…',
  ],
  chef: [
    'Bonjour! Delivering ze manuscript to ze kitchen…',
    'Ooh là là! Seasoning zis chapter to perfection…',
    'Très bien! Checking every ingredient in your story…',
    'Un moment, mon ami — simmering your editorial notes…',
    'Voilà! Tasting every paragraph for flavor…',
    'Magnifique! Folding in a little fresh polish…',
    'S’il vous plaît — plating your feedback now…',
  ],
  cheerleader: [
    'OMG!! Delivering your manuscript!! SO EXCITED!!',
    'YAY!! Polishing this up for you, bestie!!',
    'WAIT THIS CHAPTER IS ALREADY SO GOOD!!',
    'GO GO GO!! Checking every single detail!!',
    'HOLD EVERYTHING!! Dropping off your editorial notes!!',
    'EEEK!! Almost ready — you’re literally crushing this!!',
    'SO CUTE!! Making every sentence sparkle!!',
  ],
};

let lastPickedIdx = -1;

export function pickNextLoaderCharacter(): FolioCharacterId {
  // Cycle cleanly across all 3 characters so every AI call feels fresh
  const candidates = ALL_CHARACTERS.filter((_, i) => i !== lastPickedIdx);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? 'beret';
  lastPickedIdx = ALL_CHARACTERS.indexOf(chosen);
  return chosen;
}
