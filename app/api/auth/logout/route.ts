import { NextResponse } from "next/server";
import { withPublic } from "@/lib/api/withAccess";
import { destroySession } from "@/lib/auth";

export const POST = withPublic(async () => {
  try {
    await destroySession();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Logout error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
});
