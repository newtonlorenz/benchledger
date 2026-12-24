/** A workshop in full swing, for people who want to look around before they bring their own. Everything in it is made up. */
import { Bench } from "../bench.js";
import type { BenchOptions } from "../bench.js";
import { BenchError } from "../contract/index.js";
import { ideas } from "./projects/ideas.js";
import { mount } from "./projects/mount.js";
import { slider } from "./projects/slider.js";
import { tray } from "./projects/tray.js";
import { waterer } from "./projects/waterer.js";
import { Story } from "./story.js";
import { furnish } from "./workshop.js";

/** Opens a bench and lives through nine weeks of work on it. Dates count back from now. */
export async function openDemo(options: BenchOptions = {}): Promise<Bench> {
  const story = new Story(options.now ?? (() => new Date()));
  for (const tell of [furnish, slider, waterer, mount, tray, ideas]) tell(story);
  const bench = await Bench.open({ ...options, now: story.now });
  try {
    if (bench.store.list("items").length || bench.store.list("projects").length) {
      throw new BenchError("conflict", "The demo needs an empty folder, and this one already holds a workshop. Choose another folder.");
    }
    await story.play(bench);
    await bench.analysis.idle();
    return bench;
  } catch (error) {
    await bench.close();
    throw error;
  }
}
