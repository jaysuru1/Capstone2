import "server-only";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { geminiConfig } from "@/lib/env";
import type { AiInput } from "./input";

/** Shape of the stored AI output (validated before saving). */
export const AiOutputSchema = z.object({
  performance_summary: z.string().min(1),
  impact_analysis: z.object({
    economic: z.string(),
    social: z.string(),
    environmental: z.string(),
    governance: z.string(),
  }),
  insights: z
    .array(
      z.object({
        category: z.enum(["arrivals", "economic", "social", "environmental", "governance", "data"]),
        trend: z.enum(["increasing", "decreasing", "stable", "concern", "opportunity", "insufficient_data"]),
        statement: z.string(),
        evidence: z.string(),
      }),
    )
    .max(15),
  recommendations: z
    .array(
      z.object({
        title: z.string(),
        priority: z.enum(["high", "medium", "low"]),
        rationale: z.string(),
        based_on: z.string(),
      }),
    )
    .max(10),
  data_limitations: z.array(z.string()).max(10),
});
export type AiOutput = z.infer<typeof AiOutputSchema>;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    performance_summary: { type: "string", description: "3-5 sentence summary of overall tourism performance for the period." },
    impact_analysis: {
      type: "object",
      properties: {
        economic: { type: "string" },
        social: { type: "string" },
        environmental: { type: "string" },
        governance: { type: "string" },
      },
      required: ["economic", "social", "environmental", "governance"],
    },
    insights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: { type: "string", enum: ["arrivals", "economic", "social", "environmental", "governance", "data"] },
          trend: { type: "string", enum: ["increasing", "decreasing", "stable", "concern", "opportunity", "insufficient_data"] },
          statement: { type: "string" },
          evidence: { type: "string", description: "The exact figures from the input that support the statement." },
        },
        required: ["category", "trend", "statement", "evidence"],
      },
    },
    recommendations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          rationale: { type: "string", description: "Why this is recommended, referring to the data." },
          based_on: { type: "string", description: "The specific indicator(s) and values this is based on." },
        },
        required: ["title", "priority", "rationale", "based_on"],
      },
    },
    data_limitations: { type: "array", items: { type: "string" } },
  },
  required: ["performance_summary", "impact_analysis", "insights", "recommendations", "data_limitations"],
};

const SYSTEM_INSTRUCTION = `You are a tourism impact analyst assisting the Municipal Tourism, Culture and Arts Office (MTCAO) of Daet, Camarines Norte, Philippines.
You receive ONLY aggregated statistics as JSON. Write a clear, professional assessment for municipal decision-makers.

STRICT RULES:
1. Use only figures present in the input. NEVER invent, estimate or extrapolate visitor counts, revenue, employment, or environmental measurements.
2. When a value is null, zero records, or listed under data_completeness, say the data is missing or incomplete instead of guessing.
3. Clearly distinguish documented revenue from estimated revenue, and verified records from pending ones.
4. Do not present any projection as a confirmed result. Do not forecast numbers.
5. Every insight must cite its evidence (the exact input values). Every recommendation must explain its rationale and the indicator it is based on.
6. If contains_demonstration_data is true, state in data_limitations that the results are based on demonstration data and are not official statistics.
7. Recommendations must be practical for a Philippine municipal tourism office (e.g., coordination with barangays, MENRO, DOT Region V, local businesses, CONNECT-DAET subsystems).
8. Use Philippine peso (₱) for money. Be concise and neutral. No markdown headings.`;

export class AiNotConfiguredError extends Error {}

export async function generateTourismAnalysis(input: AiInput): Promise<{ output: AiOutput; model: string }> {
  const { apiKey, model } = geminiConfig();
  if (!apiKey) throw new AiNotConfiguredError("GEMINI_API_KEY is not configured on the server.");

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [{ text: `Analyze the tourism impact of Daet for the period below and respond in the required JSON format.\n\nINPUT DATA:\n${JSON.stringify(input)}` }],
      },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.2,
      responseMimeType: "application/json",
      responseJsonSchema: RESPONSE_SCHEMA,
      abortSignal: AbortSignal.timeout(90_000),
    },
  });

  const text = response.text;
  if (!text) throw new Error("The AI service returned an empty response.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The AI service returned a response that is not valid JSON.");
  }
  const result = AiOutputSchema.safeParse(parsed);
  if (!result.success) throw new Error("The AI response did not match the expected structure. Please try again.");
  return { output: result.data, model };
}
