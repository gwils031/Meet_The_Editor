# Book Editing Reference & Application Requirements Baseline

**Document Status:** Draft / Baseline for Audit  
**Date:** December 17, 2026  
**Purpose:** Comprehensive reference of professional human book-editing capabilities mapped against writer shortcomings, paired with a focused, auditable requirements baseline for a low-cost editing tool.

---

## Part 1: Complete Human Editor Feature Matrix

Professional book editing is divided into four sequential stages, plus a fifth "workflow" layer governing how feedback is delivered.

### Stage 1: Developmental Editing (Big-Picture Story & Structure)
*Focuses on the manuscript as a whole—whether the story works before addressing individual sentences.*

| Editor Feature / Capability | What a Human Editor Actually Does (In Detail) | Writer Shortcomings / Problems It Solves | Automation Feasibility |
| :--- | :--- | :--- | :--- |
| **Plot Architecture & Pacing** | Evaluates story structure, inciting incident placement, midpoint turn, climax, and resolution. Identifies sagging middles, rushed endings, or chapters where nothing changes. | "Sagging middle" syndrome; slow openings; rushed or unearned endings; filler chapters. | **AI (Macro)** — Requires compressed chapter summaries / beat sheets. |
| **Plot Holes & Causality** | Traces cause-and-effect chains across the entire book. Flags unresolved setups (Chekhov's guns), impossible travel times, convenient coincidences (deus ex machina), and logical contradictions. | Dropped subplots; forgetting an item or promise introduced 10 chapters ago; events happening without logical cause. | **AI (Reasoning)** — Strongest when paired with a structured Beat Sheet. |
| **Character Arcs & Motivation** | Checks whether key characters have clear goals, internal flaws, and believable emotional growth. Flags moments where a character acts "out of character" just to force the plot forward. | Passive protagonists; flat or static characters; characters making nonsensical decisions to serve the plot. | **AI (Macro)** — Possible with character-arc tracking prompts, though nuanced. |
| **Character Knowledge Tracking** | Tracks exactly who knows which secrets at every point in the timeline. Flags when a character reacts to or references information they were not present to learn. | "Information leaks" where a character magically knows something only the reader or another character witnessed. | **Hybrid (DB + AI)** — Tracked per scene in a ledger, audited by AI. |
| **World-Building & Internal Rules** | Ensures magic systems, technology, laws, economics, and setting rules remain logically consistent and do not break their own established limits. | Changing the rules of a magic/tech system mid-book to escape a corner; contradictory geography or politics. | **Hybrid (Story Bible + AI)** — Rules stored in a ledger, checked against drafts. |
| **Point of View (POV) & Narrative Distance** | Checks that POV rules are respected (e.g., no "head-hopping" in third-person limited) and that the narrator only perceives what their perspective allows. | Accidental head-hopping; omniscient intrusions in a tight POV; telling the reader what a character cannot see or know. | **AI (Scene-Level)** — Detectable at the chapter/scene level. |
| **Scene Structure & Purpose** | Evaluates whether each scene has a clear goal, conflict, and outcome (a shift in value charge), and flags scenes that start too early or end too late. | Aimless scenes; "throat-clearing" openings; scenes where characters talk with no tension or forward movement. | **AI (Scene-Level)** — Evaluable per scene. |
| **Theme, Stakes & Emotional Payoff** | Assesses whether stakes escalate, whether emotional beats land, and whether the ending satisfies the core question posed at the beginning. | Low stakes; anti-climactic endings; muddled or preachy themes; emotional whiplash. | **Human / High-End AI** — Hardest for software; relies heavily on human taste. |
| **Genre Expectations & Reader Promise** | Checks that the manuscript delivers on the conventions of its genre (e.g., fair mystery clues, satisfying romance arc, sustained thriller tension). | Misaligned tone; failing to deliver the payoff readers of that genre expect. | **AI (Macro)** — Can benchmark against genre conventions. |

---

### Stage 2: Line Editing (Craft, Prose & Voice)
*Focuses on the paragraph and sentence level—how effectively the story is told without erasing the author's unique voice.*

| Editor Feature / Capability | What a Human Editor Actually Does (In Detail) | Writer Shortcomings / Problems It Solves | Automation Feasibility |
| :--- | :--- | :--- | :--- |
| **Show vs. Tell** | Identifies passages where emotions, traits, or action are summarized abstractly ("He was furious") instead of rendered through physical action, sensory detail, and subtext. | Flat, summary-heavy prose; emotional distance; telling the reader how to feel instead of making them feel it. | **AI (Paragraph-Level)** — Rules can flag weak "was/felt" verbs; AI judges context. |
| **Filter Words & Psychic Distance** | Flags unnecessary sensory filters ("she saw," "he heard," "she felt," "he realized") that put distance between the reader and the character's immediate experience. | Clunky, distanced prose that reminds the reader they are watching a character rather than inhabiting them. | **Pure Software (Rules)** — Easily caught with deterministic word/pattern lists. |
| **Sentence Rhythm & Variety** | Checks for monotonous sentence lengths, repetitive sentence starters (e.g., starting five sentences in a row with "He" or "The"), and awkward cadence. | Choppy, robotic prose or exhausting walls of run-on sentences. | **Pure Software (Metrics)** — Sentence-length distribution and starter checks are 100% deterministic. |
| **Dialogue Craft & Subtext** | Evaluates whether dialogue sounds natural when spoken aloud, whether characters have distinct voices, and whether they are delivering unnatural exposition ("As you know, Bob..."). | Stiff, unnatural dialogue; every character sounding identical; characters explaining things purely for the reader's benefit. | **AI (Scene-Level)** — Free Text-to-Speech read-aloud also helps authors hear stiffness. |
| **Word Choice, Crutches & Echoes** | Catches pet words the author overuses ("just," "suddenly," "nodded," "shrugged"), redundant modifiers ("whispered quietly"), clichés, and unintentional word repetition within the same paragraph ("echoes"). | Repetitive vocabulary; crutch words; tired clichés; distracting word echoes. | **Pure Software (Rules)** — Frequency analysis, proximity checks, and crutch dictionaries. |
| **Passive Voice & Weak Verbs** | Flags overuse of passive constructions and weak verb + adverb pairs ("walked slowly" vs. "shuffled") where stronger active verbs would sharpen imagery. | Lifeless, bloated prose; adverb overload. | **Pure Software (NLP/Rules)** — Standard POS-tagging and regex rules catch this reliably. |
| **Clarity, Ambiguity & Visual Staging** | Ensures the reader can physically picture where characters are in a room ("white room syndrome"), who is speaking, and what pronouns ("he/she/it") refer to. | Confusing action scenes; unclear pronoun antecedents; floating heads talking in an undescribed void. | **AI (Paragraph-Level)** — Requires spatial and contextual comprehension. |
| **Info-Dumping & Exposition Pacing** | Flags large blocks of backstory or world history dropped all at once, suggesting ways to weave facts into active scenes. | Boring multi-paragraph history lessons that halt narrative momentum. | **AI (Scene-Level)** — Can flag exposition-heavy blocks with zero action/dialogue. |

---

### Stage 3: Copyediting (Mechanics, Style Sheet & Continuity)
*Focuses on correctness, internal consistency, and adherence to language rules.*

| Editor Feature / Capability | What a Human Editor Actually Does (In Detail) | Writer Shortcomings / Problems It Solves | Automation Feasibility |
| :--- | :--- | :--- | :--- |
| **Style Sheet & Continuity Auditing** | Builds and maintains a master reference of every character's physical traits, clothing, injuries, relationships, location details, and custom spellings—flagging any contradiction across chapters. | Eye color changing from blue to green; a scar switching cheeks; spelling a town "Eldoria" in Ch. 1 and "Eldorya" in Ch. 9. | **Hybrid (Database + AI)** — Lookup/spelling is pure software; semantic contradiction needs AI. |
| **Timeline & Chronology Check** | Tracks days of the week, seasons, moon phases, character ages, and elapsed time between events to ensure the calendar holds up. | Saying "yesterday" for an event three days ago; summer turning to winter in two weeks; math errors in character ages. | **Hybrid (Timeline Log + AI)** — Extracted per chapter, verified chronologically. |
| **Grammar & Syntax** | Corrects subject-verb disagreement, dangling modifiers, comma splices, unintended sentence fragments, and broken parallel structure. | Unintended grammatical errors that make a book look amateurish or self-published without care. | **Pure Software (~90%)** — Open-source engines (e.g., LanguageTool) handle the vast majority. |
| **Punctuation & Dialogue Mechanics** | Enforces proper quotation mark usage, dialogue tags vs. action beats (comma vs. period), em-dashes vs. en-dashes, ellipses, and serial (Oxford) commas. | Incorrect dialogue punctuation (a top self-publishing giveaway); inconsistent dash/comma usage. | **Pure Software (Rules)** — Deterministic rules + style settings. |
| **Tense Consistency** | Ensures the narrative stays in its chosen tense (e.g., past tense) and flags accidental slips into present tense (or vice versa) outside of dialogue. | Accidental tense-shifting mid-paragraph or mid-scene. | **Hybrid (NLP + AI)** — Basic verb-tense checks catch most; AI handles flashbacks/dialogue cleanly. |
| **Spelling, Homophones & Custom Dictionary** | Catches misspellings, context-dependent homophones ("their/there/they're," "peek/peak/pique," "lead/led"), and enforces US vs. UK spelling consistently. | Typos; wrong-word homophones that standard spellcheckers miss; mixing US and UK spellings. | **Pure Software + Light AI** — LanguageTool catches most; LLM catches rare contextual homophones. |
| **Real-World Fact Checking** | Verifies real-world details—geography, historical dates, firearm/medical/legal accuracy, or scientific terms—when set in the real world. | Embarrassing real-world errors (e.g., impossible drive times or anachronistic objects). | **AI + Search** — Targeted fact verification on demand. |

---

### Stage 4: Proofreading (Final Pre-Publication Polish)
*The last line of defense after all edits and formatting are complete.*

| Editor Feature / Capability | What a Human Editor Actually Does (In Detail) | Writer Shortcomings / Problems It Solves | Automation Feasibility |
| :--- | :--- | :--- | :--- |
| **Final Typo & Missing/Doubled Word Sweep** | Catches stray typos, missing small words ("the," "to," "a"), doubled words ("the the"), and broken edits left over from earlier revision rounds. | "Author blindness"—writers read what they *meant* to write instead of what is actually on the page. | **Pure Software** — Deterministic checks + Read-Aloud TTS. |
| **Formatting & Typography Audit** | Checks consistent chapter headings, scene-break markers, indentation, smart/curly quotes, italics consistency (for internal thoughts), and stray double spaces. | Messy ebook/print formatting; inconsistent straight vs. curly quotes; unclosed quotation marks or italics. | **Pure Software** — 100% deterministic regex/parser checks. |
| **Front/Back Matter & Cross-References** | Verifies chapter numbering, table of contents alignment, copyright/dedication pages, and any internal references ("as mentioned in Chapter 3"). | Skipped chapter numbers; mismatched chapter titles in the Table of Contents. | **Pure Software** — 100% deterministic. |

---

### Stage 5: Editorial Workflow Principles (How Feedback Is Delivered)
*UX principles that make editing usable and safe for the author's voice.*

- **Non-Destructive Suggestions:** Use tracked changes, diffs, or margin comments; never silently overwrite the author's manuscript.
- **Voice Preservation:** Adapt to the author's natural style and intentional rule-breaking (e.g., stylistic fragments) rather than forcing sterile prose.
- **Prioritized Feedback:** Separate "must-fix" structural/continuity breaks from minor stylistic preferences so the author isn't overwhelmed.
- **Exportable Style Sheet:** Maintain a persistent Story Bible / Style Sheet that can carry forward into sequels.

---

## Part 2: Auditable Requirements Baseline (Friend's Specific Needs)

Use the checkboxes below to audit, prioritize, or lock in scope before deciding whether to stack existing tools or build a custom application.

### 1. Core Problems to Solve (Primary Scope)
- [ ] **Plot Hole Auditing:** Track chapter-by-chapter events, setups, payoffs, timelines, and character knowledge across the entire manuscript to flag dropped threads, causality breaks, and information leaks.
- [ ] **Inconsistency & Continuity Auditing:** Catch contradictions in character traits, physical descriptions, locations, and world rules across chapters, citing the exact earlier chapter/paragraph.
- [ ] **Story Bible & Description Bank:** Maintain a searchable reference of characters and locations (including past descriptions used in the text, plus optional reference images for visual consistency).
- [ ] **Spelling & Grammar Checking:** Reliable, low-noise mechanical checking for typos, punctuation, dialogue mechanics, homophones, and grammar—backed by a custom dictionary so character and world names are not flagged.

### 2. Optional / Secondary Capabilities (Nice-to-Have)
- [ ] **Mechanical Line Linter (Pure Software):** Flag filter words, crutch words, passive voice, and repeated "echo" words with zero API cost.
- [ ] **Standing Style Rules:** Configurable settings for POV, tense, and banned phrases to guide both deterministic checks and AI prompts.
- [ ] **Read-Aloud Proofing:** Built-in browser/OS Text-to-Speech to help the writer hear clunky sentences and missing words.

### 3. Technical & Operational Constraints
- [ ] **Cost Efficiency:** Keep ongoing costs free or near-zero by using deterministic software (e.g., LanguageTool, regex/NLP rules, local database) for mechanics and reference storage, reserving paid AI calls strictly for semantic continuity and macro plot-hole reasoning using pre-indexed summaries.
- [ ] **Non-Destructive & Voice-Safe:** The tool must act as an auditor and proofreader, not a ghostwriter—flagging issues and letting the writer make all final edits.
- [ ] **Low Friction:** Avoid mandatory upfront onboarding forms that block writing; allow the Story Bible and Fact Ledger to grow organically alongside the draft.
- [ ] **Platform-Agnostic Delivery:** Open to whichever deployment fits best—standalone desktop app, locally hosted web app/server, or browser/editor plugin.

---

## Part 3: Audit Notes & Decision Log

| Date | Decision / Change | Rationale |
| :--- | :--- | :--- |
| 2026-12-17 | Initial baseline created | Focused core scope on Plot Holes, Inconsistencies/Story Bible, and Spelling/Grammar. |
| | | |