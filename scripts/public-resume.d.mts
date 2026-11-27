export interface ResumePolicy {
  variant: string;
  region: string;
  keep: string[];
  deny: string[];
  allowInternalNames: string[];
}
export function redactHeader(
  md: string,
  policy: ResumePolicy
): { md: string; location: string | null };
export function verifyText(
  text: string,
  policy: ResumePolicy,
  opts?: { internalNames?: string[]; location?: string | null }
): string[];
export function internalProjectNames(): string[];
