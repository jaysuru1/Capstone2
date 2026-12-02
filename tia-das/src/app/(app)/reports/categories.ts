export const REPORT_CATEGORIES = [
  { key: "overall", label: "Overall tourism impact assessment", csv: "summary" },
  { key: "arrivals", label: "Tourist arrivals", csv: "arrivals" },
  { key: "economic", label: "Economic impact", csv: "economic" },
  { key: "social", label: "Social impact", csv: "social" },
  { key: "environmental", label: "Environmental impact", csv: "environmental" },
  { key: "governance", label: "Governance indicators", csv: "governance-indicators" },
  { key: "ai", label: "AI-generated tourism analysis", csv: "summary" },
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]["key"];
