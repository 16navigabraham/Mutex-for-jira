// Issue panel (UI Kit). Rendering only: what to show comes from src/panel-model.js (tested), and every action
// goes through the resolver in src/panel-resolver.js. This file cannot be run outside Jira: see docs/RUNBOOK.md.
import React, { useEffect, useState, useCallback } from "react";
import ForgeReconciler, { Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, Textfield, useProductContext } from "@forge/react";
import { invoke } from "@forge/bridge";

const when = (ms) => new Date(ms).toLocaleString();

function Panel() {
  const context = useProductContext();
  const issue = context?.extension?.issue?.key;
  const [model, setModel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [reason, setReason] = useState("");
  const [allow, setAllow] = useState("");
  const [asking, setAsking] = useState(null); // "sendBack" | "hold" while the reason box is open

  const apply = (res) => {
    if (res?.model) { setModel(res.model); setAllow(res.model.allowList.join(", ")); }
    if (res && res.ok === false) setError(`${res.reason}${res.hint ? `: ${res.hint}` : ""}`);
    else setError(null);
    setNotice(res?.warning ?? null);
  };
  const load = useCallback(async () => {
    if (!issue) return;
    setBusy(true);
    try { apply(await invoke("load", { issue })); } catch (e) { setError(String(e?.message ?? e)); } finally { setBusy(false); }
  }, [issue]);
  useEffect(() => { load(); }, [load]);

  const act = async (action, withReason) => {
    setBusy(true);
    try { apply(await invoke("act", { issue, action, reason: withReason })); setAsking(null); setReason(""); }
    catch (e) { setError(String(e?.message ?? e)); } finally { setBusy(false); }
  };
  const saveAllow = async () => {
    setBusy(true);
    try { apply(await invoke("saveAllowList", { issue, project: model.project, agents: allow })); }
    catch (e) { setError(String(e?.message ?? e)); } finally { setBusy(false); }
  };

  if (!model) return error ? <SectionMessage appearance="error" title="Mutex could not load"><Text>{error}</Text></SectionMessage> : <Spinner />;
  const a = model.actions;
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={model.appearance} isBold>{model.statusLabel}</Lozenge>
        {model.holder && model.holderPrefix ? <Text>{model.holderPrefix} <Strong>{model.holder}</Strong></Text> : <Text>No agent holds this issue.</Text>}
        {model.countdown ? <Text>Lease: {model.countdown}</Text> : null}
      </Inline>
      {model.heldBy ? <Text>On hold, placed by {model.heldBy}.</Text> : null}
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
      {notice ? <SectionMessage appearance="warning"><Text>{notice}</Text></SectionMessage> : null}

      {model.summary ? (
        <Stack space="space.050">
          <Heading size="small">Submitted work{model.resultAuthor ? ` (${model.resultAuthor})` : ""}</Heading>
          <Text>{model.summary}</Text>
          {model.evidence.map((e, i) => <Text key={i}>• {e}</Text>)}
        </Stack>
      ) : null}
      {model.handoff ? (
        <Stack space="space.050">
          <Heading size="small">Handoff note{model.handoffAuthor ? ` (${model.handoffAuthor})` : ""}</Heading>
          <Text>{model.handoff}</Text>
        </Stack>
      ) : null}

      <Inline space="space.100" shouldWrap>
        {a.accept ? <Button appearance="primary" isDisabled={busy} onClick={() => act("accept")}>Accept</Button> : null}
        {a.sendBack ? <Button isDisabled={busy} onClick={() => setAsking("sendBack")}>Send back</Button> : null}
        {a.hold ? <Button isDisabled={busy} onClick={() => setAsking("hold")}>Hold</Button> : null}
        {a.unhold ? <Button isDisabled={busy} onClick={() => act("unhold")}>Lift hold</Button> : null}
        {a.forceRelease ? <Button appearance="warning" isDisabled={busy} onClick={() => act("forceRelease")}>Force release</Button> : null}
      </Inline>
      {asking ? (
        <Stack space="space.100">
          <Text>{asking === "sendBack" ? "What needs to change? The agent will read this." : "Why is it on hold? (optional)"}</Text>
          <Textfield value={reason} onChange={(e) => setReason(e.target.value)} />
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy || (asking === "sendBack" && !reason.trim())} onClick={() => act(asking, reason)}>{asking === "sendBack" ? "Send back" : "Put on hold"}</Button>
            <Button appearance="subtle" onClick={() => { setAsking(null); setReason(""); }}>Cancel</Button>
          </Inline>
        </Stack>
      ) : null}

      <Stack space="space.050">
        <Heading size="small">History</Heading>
        {model.history.length === 0 ? <Text>Nothing yet.</Text> : model.history.map((h, i) => <Text key={i}>{when(h.at)}: {h.text}</Text>)}
      </Stack>

      <Box>
        <Stack space="space.050">
          <Heading size="small">Agents allowed in {model.project}</Heading>
          <Text>Names are self-declared by agents. This list limits which names may act, it does not authenticate them. Empty means any name is accepted.</Text>
          <Textfield value={allow} onChange={(e) => setAllow(e.target.value)} />
          <Inline><Button isDisabled={busy} onClick={saveAllow}>Save list</Button></Inline>
        </Stack>
      </Box>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><Panel /></React.StrictMode>);
