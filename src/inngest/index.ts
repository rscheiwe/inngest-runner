import { apocalypseCountdown } from "./functions/apocalypse-countdown";
import { chooseApocalypse } from "./functions/choose-apocalypse";
import { simulateRecipient } from "./functions/simulate-recipient";
import { spreadCurse } from "./functions/spread-curse";
import { logExposures } from "./functions/log-exposures";
import { investigateOutbreak } from "./functions/investigate-outbreak";
import { tracePatientZero } from "./functions/trace-patient-zero";
import { declareAllClear } from "./functions/declare-all-clear";
import { deliverLetter, deliverLetterOneBigStep } from "./functions/deliver-letter";
import { helloDoomFn } from "./functions/hello-doom";
import { startChain } from "./functions/start-chain";
import { prepareDebunk } from "./functions/prepare-debunk";
import { scoreDebunk } from "./functions/score-debunk";
import { secondThoughts } from "./functions/second-thoughts";

/**
 * Every function the app exposes. `serve()` advertises this list to Inngest
 * when the app is "synced". A function missing from this array doesn't exist
 * as far as Inngest knows.
 */
export const functions = [helloDoomFn, startChain, deliverLetter, deliverLetterOneBigStep, apocalypseCountdown, chooseApocalypse, spreadCurse, simulateRecipient, logExposures, investigateOutbreak, tracePatientZero, declareAllClear, prepareDebunk, scoreDebunk, secondThoughts];
