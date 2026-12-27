"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function JoinByCode() {
  const router = useRouter();
  const [code, setCode] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (clean) router.push(`/join/${clean}`);
      }}
    >
      <input
        className="input font-mono tracking-widest uppercase"
        aria-label="Invite code"
        placeholder="INVITE CODE"
        value={code}
        maxLength={12}
        onChange={(e) => setCode(e.target.value)}
        required
      />
      <button className="btn btn-primary">Join</button>
    </form>
  );
}
