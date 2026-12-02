import "server-only";
import type { ModuleDef } from "./definitions";
import { isValidIso, todayManila } from "@/lib/period";
import { containsPersonalIdentifier } from "@/lib/validation";

export type FieldErrors = Record<string, string>;
export type Values = Record<string, string | number | null>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates form input for a module. Mirrors the database constraints so
 * users get clear messages; the database re-checks everything.
 */
export function validateModuleInput(mod: ModuleDef, form: FormData): { values: Values; errors: FieldErrors } {
  const values: Values = {};
  const errors: FieldErrors = {};
  const today = todayManila();

  for (const f of mod.fields) {
    const raw = form.get(f.name);
    const str = typeof raw === "string" ? raw.trim() : "";

    if (str === "") {
      if (f.required) errors[f.name] = `${f.label} is required.`;
      values[f.name] = null;
      continue;
    }

    switch (f.type) {
      case "date":
        if (!isValidIso(str)) errors[f.name] = "Enter a valid date.";
        else if (str > today) errors[f.name] = "Date cannot be in the future.";
        else if (str < "2000-01-01") errors[f.name] = "Date is too far in the past.";
        values[f.name] = str;
        break;
      case "int":
      case "decimal": {
        const n = Number(str.replace(/,/g, ""));
        if (!Number.isFinite(n)) {
          errors[f.name] = "Enter a valid number.";
        } else if (f.type === "int" && !Number.isInteger(n)) {
          errors[f.name] = "Enter a whole number.";
        } else if (n < 0) {
          errors[f.name] = "Negative values are not allowed.";
        } else if (f.min !== undefined && n < f.min) {
          errors[f.name] = `Must be at least ${f.min}.`;
        } else if (f.max !== undefined && n > f.max) {
          errors[f.name] = `Must be at most ${f.max}.`;
        } else if (n > 1e13) {
          errors[f.name] = "Value is too large.";
        }
        values[f.name] = n;
        break;
      }
      case "select":
        if (!f.options?.some((o) => o.value === str)) errors[f.name] = "Choose a valid option.";
        values[f.name] = str;
        break;
      case "destination":
      case "source":
        if (!UUID_RE.test(str)) errors[f.name] = "Choose a valid option.";
        values[f.name] = str;
        break;
      default: {
        const max = f.maxLength ?? 2000;
        if (str.length > max) errors[f.name] = `Maximum of ${max} characters.`;
        else if (containsPersonalIdentifier(str))
          errors[f.name] = "Remove personal identifiers (email addresses or phone numbers). Only aggregated information is allowed.";
        values[f.name] = str;
      }
    }
  }

  // Module-level rules
  const v = values;
  if (v.period_start && v.period_end && String(v.period_end) < String(v.period_start)) {
    errors.period_end = "Period end must be on or after the period start.";
  }
  if (mod.key === "economic") {
    const metrics = ["visitor_spending", "tourism_revenue", "jobs_direct", "jobs_indirect", "active_establishments", "new_establishments"];
    if (metrics.every((m) => v[m] === null)) errors._form = "Enter at least one economic figure.";
  }
  if (mod.key === "social") {
    if (v.satisfaction_rating !== null && !(Number(v.respondents) > 0)) {
      errors.respondents = "Enter the number of respondents behind the satisfaction rating.";
    }
    const any = ["satisfaction_rating", "community_participants", "community_events", "cultural_activities", "feedback_summary", "observation"];
    if (any.every((m) => v[m] === null)) errors._form = "Enter at least one social indicator, feedback summary or observation.";
  }
  if (mod.key === "environmental") {
    if (v.waste_recycled_kg !== null && v.waste_kg !== null && Number(v.waste_recycled_kg) > Number(v.waste_kg)) {
      errors.waste_recycled_kg = "Recycled waste cannot exceed total waste generated.";
    }
    const any = ["waste_kg", "waste_recycled_kg", "waste_collection_compliance", "water_m3", "electricity_kwh", "water_quality", "cleanliness_score", "observation"];
    if (any.every((m) => v[m] === null)) errors._form = "Enter at least one environmental indicator or observation.";
  }
  if (mod.key === "destinations" && v.slug && !/^[a-z0-9-]{2,60}$/.test(String(v.slug))) {
    errors.slug = "Use 2–60 lowercase letters, numbers or dashes.";
  }

  return { values, errors };
}

/** Turns database errors into user-friendly messages. */
export function friendlyDbError(message: string): string {
  if (/unique_active|duplicate key/i.test(message)) {
    return "A record for this date, destination and data source already exists. Edit the existing record instead.";
  }
  if (/row-level security|permission denied/i.test(message)) return "You do not have permission to perform this action.";
  if (/future/i.test(message)) return "Reporting dates cannot be in the future.";
  if (/check constraint/i.test(message)) return "Some values are outside the allowed range. Please review the form.";
  if (/Archived records/i.test(message)) return "Archived records cannot be edited. Restore the record first.";
  return message;
}
