import { NextResponse } from "next/server";
import { z } from "zod";
import { withStaffAuth } from "@/lib/api/with-auth";
import type { StaffSession } from "@/lib/auth/staff";
import { AssessmentFieldsSchema, getAssessment, writeAssessment } from "@/lib/visits/assessment";

export const dynamic = "force-dynamic";

const VisitId = z.string().uuid();
const PostSchema = z.object({
  action: z.enum(["complete", "correct"]),
  fields: AssessmentFieldsSchema,
  reason: z.string().max(500).optional(),
});

type AssessmentRouteContext = { params: Promise<{ visitId: string }> };

async function ctx(request: Request, context: AssessmentRouteContext) {
  const session = (request as Request & { staffSession?: StaffSession }).staffSession!;
  const visitId = VisitId.safeParse((await context.params).visitId);
  return { session, visitId: visitId.success ? visitId.data : null };
}

async function body(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Clinical staff only. Care assignment is enforced again in the database functions. */
export const GET = withStaffAuth(async (request: Request, context: AssessmentRouteContext) => {
  const { session, visitId } = await ctx(request, context);
  if (!visitId) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await getAssessment(session, visitId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data, { headers: { "Cache-Control": "no-store" } });
}, ["nurse", "doctor"]);

export const PUT = withStaffAuth(async (request: Request, context: AssessmentRouteContext) => {
  const { session, visitId } = await ctx(request, context);
  const parsed = z.object({ fields: AssessmentFieldsSchema }).safeParse(await body(request));
  if (!visitId || !parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const result = await writeAssessment(session, visitId, "draft", parsed.data.fields);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, assessmentId: result.data });
}, ["nurse", "doctor"]);

export const POST = withStaffAuth(async (request: Request, context: AssessmentRouteContext) => {
  const { session, visitId } = await ctx(request, context);
  const parsed = PostSchema.safeParse(await body(request));
  if (!visitId || !parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const { action, fields, reason } = parsed.data;
  const result = await writeAssessment(session, visitId, action, fields, reason);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, assessmentId: result.data });
}, ["nurse", "doctor"]);
