/** Which function runs which operation. */
import type { Handlers } from "./context.js";
import { add_file, read_file, save_file } from "./files.js";
import { get_settings, remove, save_settings, undo } from "./history.js";
import { save_order } from "./orders.js";
import { save_project, save_version } from "./projects.js";
import { fetch, find_stock, get_item, get_project, get_shopping, list_activity, list_machines, list_projects, recall, search, workshop_overview } from "./reading.js";
import { save_run } from "./runs.js";
import { save_stock } from "./stock.js";
import { add_notes, ask_maker, save_task } from "./tasks.js";

export const HANDLERS: Handlers = {
  workshop_overview, search, fetch, get_project, find_stock, recall, read_file, get_item, list_projects, list_machines, get_shopping, list_activity, get_settings,
  save_project, save_version, save_run, save_stock, save_order, add_notes, ask_maker, add_file, undo, remove, save_task, save_file, save_settings
};
