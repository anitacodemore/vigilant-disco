import { NextResponse } from "next/server";
import * as fs from "fs";
import * as path from "path";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wallet = searchParams.get("wallet");

  if (!wallet) return NextResponse.json({ error: "Wallet required" }, { status: 400 });

  try {
    let filePath = path.join(process.cwd(), "../../config/allowlistGroups.json");
    if (!fs.existsSync(filePath)) {
      filePath = path.join(process.cwd(), "../config/allowlistGroups.json");
      if (!fs.existsSync(filePath)) {
        return NextResponse.json({ error: "Config not found" }, { status: 404 });
      }
    }
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    
    // Find which group they belong to
    for (const [groupName, groupData] of Object.entries(data)) {
      const proofs = (groupData as any).proofs;
      if (proofs && proofs[wallet]) {
        return NextResponse.json({
          group: groupName,
          merkleRootArray: (groupData as any).merkleRootBuffer,
          proofArrays: proofs[wallet].map((p: string) => Array.from(Buffer.from(p, 'hex')))
        });
      }
    }
    
    return NextResponse.json({ group: "public", proofArrays: null });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
