/** Runs in a process of its own: reads the files it is sent. See isolate.ts for the other side. */
import { analyseFile } from "./analyse.js";
import { answerReadings } from "./readings.js";

answerReadings(analyseFile);
