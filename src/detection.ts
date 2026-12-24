/**
 * Detection for synthetic "dummy" Question forms emitted by subagents.
 *
 * Native Question fields carry the tool's header in `title`, the question text
 * in `description`, and the offered choices in `options`. Real user-facing
 * questions describe a decision and use substantive option labels. Repeated
 * probe questions use placeholder words ("dummy", "test", "placeholder",
 * "probe", "debug", "noop", "pick", "q?") and one- or two-character option
 * labels such as "a", "b", "x", or "ok".
 *
 * Only forms matching both a placeholder signal and trivial options are
 * detected; every other Question form keeps the normal 12.5-minute fallback
 * and custom best-discretion answer.
 */

const STRONG_MARKER =
  /(?:^|[^\p{L}\p{N}])(?:dummy|placeholder|probe|noop|q\?)(?:$|[^\p{L}\p{N}])/iu;
const EXACT_MARKER = /^(?:test|pick|debug)[?!.]*$/iu;
const SHORT_LABEL = /^[a-z0-9]{1,2}$/iu;
const TOKEN_LABEL = new Set(["ok", "noop"]);

const MAX_FIELDS = 3;
const MAX_OPTIONS = 4;
const MAX_MARKER_QUESTION_LENGTH = 120;
const MAX_MARKER_TITLE_LENGTH = 40;
const MAX_TRIVIAL_TOKEN_LENGTH = 8;

export interface DetectionOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
}

export interface DetectionField {
  readonly key: string;
  readonly title?: string;
  readonly description?: string;
  readonly type: "string" | "multiselect";
  readonly options: readonly DetectionOption[];
  readonly minItems?: number;
  readonly maxItems?: number;
}

export type DetectionReason = "placeholder-marker" | "trivial-placeholder";

export interface SyntheticQuestionDetection {
  readonly reason: DetectionReason;
  readonly answer: Record<string, string | readonly string[]>;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function shortToken(value: string | undefined): boolean {
  if (value === undefined) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || (trimmed.length <= MAX_TRIVIAL_TOKEN_LENGTH && !/\s/.test(trimmed));
}

function readField(value: unknown): DetectionField | undefined {
  if (!record(value) || typeof value.key !== "string" || value.key.length === 0) return undefined;
  if (value.type !== "string" && value.type !== "multiselect") return undefined;
  if (value.custom !== true || !Array.isArray(value.options)) return undefined;
  if (value.hidden === true || value.when !== undefined || value.format !== undefined ||
      value.pattern !== undefined || value.minLength !== undefined || value.maxLength !== undefined) return undefined;
  if (!optionalText(value.title) || !optionalText(value.description)) return undefined;
  const min = value.minItems;
  const max = value.maxItems;
  if (min !== undefined && (!Number.isSafeInteger(min) || (min as number) < 0 || (min as number) > 1)) return undefined;
  if (max !== undefined && (!Number.isSafeInteger(max) || (max as number) < 0)) return undefined;
  if (value.options.length < 1 || value.options.length > MAX_OPTIONS) return undefined;
  const options: DetectionOption[] = [];
  for (const option of value.options) {
    if (!record(option) || typeof option.value !== "string" || option.value.trim().length === 0 ||
        typeof option.label !== "string" || !optionalText(option.description)) return undefined;
    options.push({
      value: option.value,
      label: option.label,
      ...(option.description === undefined ? {} : { description: option.description }),
    });
  }
  return {
    key: value.key,
    ...(value.title === undefined ? {} : { title: value.title }),
    ...(value.description === undefined ? {} : { description: value.description }),
    type: value.type,
    options,
    ...(typeof min === "number" ? { minItems: min } : {}),
    ...(typeof max === "number" ? { maxItems: max } : {}),
  };
}

function isShortOption(option: DetectionOption, requireShortDescription: boolean): boolean {
  const label = option.label.trim();
  if (option.value.trim() !== label) return false;
  if (!SHORT_LABEL.test(label)) return false;
  if (requireShortDescription) {
    const description = option.description?.trim() ?? "";
    if (description.length > 2 && description.toLowerCase() !== label.toLowerCase()) return false;
  }
  return true;
}

function isTokenOption(option: DetectionOption): boolean {
  const label = option.label.trim().toLowerCase();
  return option.value.trim() === option.label.trim() && TOKEN_LABEL.has(label);
}

function firstOptionAnswer(fields: readonly DetectionField[]): Record<string, string | readonly string[]> {
  const answer: Record<string, string | readonly string[]> = {};
  for (const field of fields) {
    const value = field.options[0]!.value;
    answer[field.key] = field.type === "multiselect" ? [value] : value;
  }
  return answer;
}

/**
 * Returns the first offered option for every field when the form matches the
 * synthetic probe signature, or undefined for every other Question form.
 */
export function detectSyntheticQuestion(
  formTitle: unknown,
  rawFields: unknown,
): SyntheticQuestionDetection | undefined {
  if (typeof formTitle !== "string" || !Array.isArray(rawFields)) return undefined;
  if (rawFields.length < 1 || rawFields.length > MAX_FIELDS) return undefined;
  const fields: DetectionField[] = [];
  for (const item of rawFields) {
    const field = readField(item);
    if (field === undefined) return undefined;
    fields.push(field);
  }

  // Only the question text (field description) and form title signal a
  // placeholder; a short header such as "Pick" alone must not trigger detection.
  const texts = [formTitle, ...fields.map((field) => field.description ?? "")];
  const hasMarker = texts.some((text) =>
    STRONG_MARKER.test(text) || EXACT_MARKER.test(text.trim()));
  const markerShape = hasMarker &&
    formTitle.length <= MAX_MARKER_TITLE_LENGTH &&
    fields.every((field) =>
      (field.description ?? "").length <= MAX_MARKER_QUESTION_LENGTH &&
      (field.title ?? "").length <= MAX_MARKER_TITLE_LENGTH &&
      field.options.every((option) => isShortOption(option, false) || isTokenOption(option)));
  const trivialShape = fields.every((field) =>
    shortToken(field.description) &&
    shortToken(field.title) &&
    field.options.every((option) => isShortOption(option, true)));

  if (!markerShape && !trivialShape) return undefined;
  return {
    reason: markerShape ? "placeholder-marker" : "trivial-placeholder",
    answer: firstOptionAnswer(fields),
  };
}
