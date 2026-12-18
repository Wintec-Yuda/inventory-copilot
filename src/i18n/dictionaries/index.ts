import type { Locale } from "../config";
import { en } from "./en";
import { id } from "./id";

export const dictionaries: Record<Locale, typeof en> = { en, id };
