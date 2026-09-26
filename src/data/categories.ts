/**
 * Six buckets that a history explorer actually wants to filter by, derived
 * from a Wikidata class label (P31). Matching is by keyword on the class
 * label rather than an exhaustive QID table: Wikidata has thousands of event
 * classes and subclass traversal times out on the endpoint, while a keyword
 * pass covers the long tail ("naval battle", "tank battle", "siege") for free.
 *
 * Shared by the build script and the live viewport queries so a pin looks the
 * same however it arrived. Keep this file dependency-free — scripts/ imports
 * it through a small re-export, and the browser imports it directly.
 */

export type CategoryId =
  | 'conflict'
  | 'politics'
  | 'disaster'
  | 'science'
  | 'culture'
  | 'sport'
  | 'other';

export interface Category {
  id: CategoryId;
  label: string;
  color: string;
}

export const CATEGORIES: Category[] = [
  { id: 'conflict', label: 'Conflict', color: '#c0392b' },
  { id: 'politics', label: 'Politics', color: '#2c6fbb' },
  { id: 'disaster', label: 'Disaster', color: '#b8860b' },
  { id: 'science', label: 'Science', color: '#1f8a70' },
  { id: 'culture', label: 'Culture', color: '#8e44ad' },
  { id: 'sport', label: 'Sport', color: '#d2691e' },
  { id: 'other', label: 'Other', color: '#6b7280' },
];

export const CATEGORY_COLOR: Record<CategoryId, string> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c.color])
) as Record<CategoryId, string>;

/** Ordered: the first pattern that matches the class label wins. */
const RULES: Array<[CategoryId, RegExp]> = [
  ['conflict', /battle|\bwar\b|warfare|siege|massacre|genocide|military|invasion|rebellion|uprising|revolt|revolution|mutiny|insurgen|conflict|campaign|raid|bombing|attack|coup|crusade|skirmish|blockade/],
  ['disaster', /disaster|earthquake|flood|famine|epidemic|pandemic|outbreak|eruption|volcan|hurricane|cyclone|typhoon|tornado|tsunami|wildfire|\bfire\b|shipwreck|crash|derailment|accident|explosion|plague|drought|landslide|avalanche/],
  ['science', /discovery|invention|expedition|exploration|spaceflight|space mission|mission|experiment|scientific|astronom|eclipse|comet|voyage|first ascent|patent|observation|launch/],
  ['sport', /sport|tournament|championship|olympic|cup|league|season|race|grand prix|match|regatta|marathon|games/],
  ['culture', /festival|exhibition|fair|ceremony|award|prize|concert|opera|premiere|publication|artwork|painting|sculpture|architect|construction|building|cathedral|temple|monument|religio|council|synod|pilgrimage|coronation|television|animated|sitcom|\bfilm\b|franchise|\bseries\b|language|literature|music|album|cuisine|beverage/],
  ['politics', /empire|dynasty|kingdom|republic|civilization|election|referendum|treaty|agreement|accord|convention|summit|conference|law|act\b|constitution|independence|founding|establishment|abolition|assassination|trial|protest|demonstration|strike|reform|annexation|partition|dissolution|state|polic|diplomat|parliament|census/],
];

/** Wikidata classes that mean "this isn't a historical event at all". */
export const JUNK_CLASS_PATTERN =
  /wikimedia (list|category|disambiguation|template|project)|list article|disambiguation page/;

export function categorize(classLabel: string | undefined): CategoryId {
  if (!classLabel) return 'other';
  const label = classLabel.toLowerCase();
  for (const [id, pattern] of RULES) {
    if (pattern.test(label)) return id;
  }
  return 'other';
}
