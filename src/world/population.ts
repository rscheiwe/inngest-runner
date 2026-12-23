/**
 * The cast. "you" is the human player; "grandma" is patient zero.
 * Everyone else is a bot (they get a brain in M5).
 */
export const YOU = "you";
export const GRANDMA = "grandma";

export const BOTS = [
  "aunt-linda", "uncle-bob", "cousin-greg", "pastor-dave", "your-old-boss",
  "mrs-henderson", "coach-randy", "dentist-pam", "neighbor-steve", "cousin-tiffany",
  "great-uncle-earl", "book-club-barb", "hoa-president-gary", "yoga-instructor-zen",
  "mailman-carl", "aunt-patricia", "stepdad-ron", "cousin-brayden", "mrs-o-malley",
  "the-other-kevin", "auntie-mae", "grandpa-joe", "realtor-sandy", "vet-dr-lopez",
  "barista-jules", "landlord-frank", "babysitter-kayla", "pta-mom-denise",
  "golf-buddy-hal", "choir-director-ann", "plumber-vince", "aunt-dot",
  "cousin-marcus", "ex-roommate-tyler", "florist-rosa", "crossfit-chad",
  "librarian-ms-kim", "uncle-sal",
];

export const EVERYONE = [YOU, GRANDMA, ...BOTS];

export const CHAIN_LETTER_BODY = `FWD: FWD: FWD: FW: RE: FWD: URGENT!!!!

Forward this to 5 friends within 60 seconds or the APOCALYPSE BEGINS.
This is NOT a joke. My friend's cousin didn't forward it and now ALL HIS SOCKS ARE LEFT SOCKS.

🙏🙏🙏 Love, Grandma 💛`;

export const pretty = (id: string) =>
  id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
