/**
 * PresentationGraphics.jsx
 * Bespoke light editorial SVG illustrations and information diagrams for the SHA research deck.
 * Uses only the institutional light palette: slate-navy ink, pale blue, muted green, and soft gold.
 */
import React from "react";

/**
 * Interactive 4-stage workflow diagram for Slide 01:
 * Household -> Income sources -> Ledger -> Assessment statement.
 */
export function CoverProcessDiagram({ activeStage = "ledger", onSelectStage }) {
  const nodes = [
    {
      id: "household",
      step: "01",
      title: "Household",
      sub: "Profile & context",
      accent: "#286E9D",
      tint: "#F0F6FB",
      line: "#C4D9E8",
      x: 24,
      y: 26,
      w: 184,
      h: 96
    },
    {
      id: "sources",
      step: "02",
      title: "Income sources",
      sub: "Receipts separated",
      accent: "#286E9D",
      tint: "#F0F6FB",
      line: "#C4D9E8",
      x: 256,
      y: 26,
      w: 184,
      h: 96
    },
    {
      id: "ledger",
      step: "03",
      title: "Ledger",
      sub: "Opening stock & costs",
      accent: "#397B62",
      tint: "#EFF6F1",
      line: "#C6DDCD",
      x: 24,
      y: 168,
      w: 184,
      h: 96
    },
    {
      id: "statement",
      step: "04",
      title: "Assessment statement",
      sub: "Traceable & reviewable",
      accent: "#397B62",
      tint: "#EFF6F1",
      line: "#C6DDCD",
      x: 256,
      y: 168,
      w: 184,
      h: 96
    }
  ];

  const activeNode = nodes.find((n) => n.id === activeStage) || nodes[2];

  return (
    <div className="v3-cover-diagram-wrap">
      <svg
        viewBox="0 0 464 300"
        className="v3-cover-process-svg"
        role="img"
        aria-label="Four-stage household income assessment workflow: Household, Income sources, Ledger, and Assessment statement"
      >
        <defs>
          <marker
            id="v3-flow-arrow-blue"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 1 1 L 9 5 L 1 9 z" fill="#286E9D" />
          </marker>
          <marker
            id="v3-flow-arrow-green"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 1 1 L 9 5 L 1 9 z" fill="#397B62" />
          </marker>
        </defs>

        {/* Fine architectural grid lines */}
        <line x1="16" y1="145" x2="448" y2="145" stroke="#DBE5EC" strokeWidth="1" strokeDasharray="3 4" />
        <line x1="232" y1="16" x2="232" y2="274" stroke="#DBE5EC" strokeWidth="1" strokeDasharray="3 4" />

        {/* Stage 1 -> Stage 2 */}
        <line
          x1="210"
          y1="74"
          x2="250"
          y2="74"
          stroke="#286E9D"
          strokeWidth="1.5"
          markerEnd="url(#v3-flow-arrow-blue)"
        />
        {/* Stage 2 -> Stage 3 step connector */}
        <path
          d="M 348 124 L 348 145 L 116 145 L 116 162"
          fill="none"
          stroke="#286E9D"
          strokeWidth="1.5"
          markerEnd="url(#v3-flow-arrow-blue)"
        />
        {/* Stage 3 -> Stage 4 */}
        <line
          x1="210"
          y1="216"
          x2="250"
          y2="216"
          stroke="#397B62"
          strokeWidth="1.5"
          markerEnd="url(#v3-flow-arrow-green)"
        />

        {nodes.map((node) => {
          const isSelected = node.id === activeNode.id;
          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              className={`v3-svg-stage-node${isSelected ? " is-selected" : ""}`}
              onClick={() => onSelectStage?.(node.id)}
              style={{ cursor: onSelectStage ? "pointer" : "default" }}
            >
              <rect
                x="0"
                y="0"
                width={node.w}
                height={node.h}
                rx="9"
                fill={isSelected ? node.tint : "#FFFFFF"}
                stroke={isSelected ? node.accent : node.line}
                strokeWidth={isSelected ? "1.75" : "1.25"}
              />
              <line
                x1="14"
                y1="30"
                x2={node.w - 14}
                y2="30"
                stroke="#EAF0F4"
                strokeWidth="1"
              />
              <text
                x="14"
                y="21"
                fill={node.accent}
                fontSize="11"
                fontFamily="Consolas, 'Courier New', monospace"
                fontWeight="700"
              >
                {node.step}
              </text>
              <text
                x={node.w - 14}
                y="21"
                textAnchor="end"
                fill="#6F8293"
                fontSize="10"
                fontFamily="Arial, Helvetica, sans-serif"
              >
                {isSelected ? "SELECTED" : "STAGE"}
              </text>
              <text
                x="14"
                y="55"
                fill="#18364F"
                fontSize="16"
                fontFamily="'Times New Roman', Times, serif"
                fontWeight="600"
              >
                {node.title}
              </text>
              <text
                x="14"
                y="76"
                fill="#405A70"
                fontSize="12"
                fontFamily="Arial, Helvetica, sans-serif"
              >
                {node.sub}
              </text>
            </g>
          );
        })}

        {/* Annotation bar */}
        <text
          x="24"
          y="290"
          fill="#6F8293"
          fontSize="11"
          fontFamily="Arial, Helvetica, sans-serif"
        >
          Click any stage to inspect its role in the reconstruction sequence.
        </text>
      </svg>
    </div>
  );
}

/**
 * Case illustration 1: Wanjiru — Retail market trader (market stall, produce crates, counter ledger).
 */
export function WanjiruTraderIllustration({ className = "v3-case-svg" }) {
  return (
    <svg
      viewBox="0 0 180 116"
      className={className}
      role="img"
      aria-label="Illustration of a retail market trader stall, produce crates, and counter ledger"
    >
      <rect x="6" y="6" width="168" height="104" rx="8" fill="#F5F9FC" stroke="#DBE5EC" strokeWidth="1" />
      {/* Stall awning */}
      <path d="M 24 38 L 36 22 L 106 22 L 116 38 Z" fill="#E6F0F7" stroke="#286E9D" strokeWidth="1.5" strokeLinejoin="round" />
      <line x1="48" y1="22" x2="44" y2="38" stroke="#286E9D" strokeWidth="1.2" />
      <line x1="71" y1="22" x2="71" y2="38" stroke="#286E9D" strokeWidth="1.2" />
      <line x1="94" y1="22" x2="98" y2="38" stroke="#286E9D" strokeWidth="1.2" />
      {/* Stall posts & counter */}
      <line x1="30" y1="38" x2="30" y2="92" stroke="#18364F" strokeWidth="1.5" />
      <line x1="110" y1="38" x2="110" y2="92" stroke="#18364F" strokeWidth="1.5" />
      <rect x="24" y="64" width="92" height="28" rx="3" fill="#FFFFFF" stroke="#18364F" strokeWidth="1.5" />
      {/* Produce crates */}
      <rect x="34" y="51" width="22" height="13" rx="2" fill="#EFF6F1" stroke="#397B62" strokeWidth="1.4" />
      <circle cx="40" cy="48" r="3" fill="#FBF7EE" stroke="#A77B3C" strokeWidth="1.2" />
      <circle cx="47" cy="48" r="3" fill="#FBF7EE" stroke="#A77B3C" strokeWidth="1.2" />
      <rect x="62" y="51" width="22" height="13" rx="2" fill="#EFF6F1" stroke="#397B62" strokeWidth="1.4" />
      <circle cx="69" cy="48" r="3" fill="#EFF6F1" stroke="#397B62" strokeWidth="1.2" />
      <circle cx="77" cy="48" r="3" fill="#EFF6F1" stroke="#397B62" strokeWidth="1.2" />
      {/* Counter scale */}
      <path d="M 92 64 L 96 54 L 104 54 L 108 64" fill="none" stroke="#18364F" strokeWidth="1.4" />
      <path d="M 91 50 L 109 50" stroke="#A77B3C" strokeWidth="1.6" strokeLinecap="round" />
      {/* Notebook ledger */}
      <rect x="124" y="34" width="38" height="54" rx="4" fill="#FFFFFF" stroke="#286E9D" strokeWidth="1.5" />
      <line x1="131" y1="45" x2="155" y2="45" stroke="#286E9D" strokeWidth="1.4" />
      <line x1="131" y1="54" x2="155" y2="54" stroke="#DBE5EC" strokeWidth="1.2" />
      <line x1="131" y1="62" x2="150" y2="62" stroke="#DBE5EC" strokeWidth="1.2" />
      <line x1="131" y1="70" x2="155" y2="70" stroke="#397B62" strokeWidth="1.4" />
      <text x="131" y="82" fill="#397B62" fontSize="8" fontFamily="Consolas, monospace" fontWeight="700">KSh</text>
    </svg>
  );
}

/**
 * Case illustration 2: Mama Wanjiku — Subsistence / smallholder farmer (rows, crops, seasonal calendar).
 */
export function WanjikuFarmerIllustration({ className = "v3-case-svg" }) {
  return (
    <svg
      viewBox="0 0 180 116"
      className={className}
      role="img"
      aria-label="Illustration of crop rows, seasonal calendar, and harvest basket"
    >
      <rect x="6" y="6" width="168" height="104" rx="8" fill="#EFF6F1" stroke="#C6DDCD" strokeWidth="1" />
      {/* Cultivated rows */}
      <path d="M 18 92 Q 56 76 112 88" fill="none" stroke="#397B62" strokeWidth="1.5" />
      <path d="M 24 80 Q 62 66 106 76" fill="none" stroke="#397B62" strokeWidth="1.4" />
      {/* Crop stalks */}
      <line x1="38" y1="75" x2="38" y2="42" stroke="#2E694F" strokeWidth="1.5" />
      <path d="M 38 56 Q 28 50 26 44 M 38 50 Q 48 44 50 38" fill="none" stroke="#397B62" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="62" y1="72" x2="62" y2="36" stroke="#2E694F" strokeWidth="1.5" />
      <path d="M 62 52 Q 52 46 50 40 M 62 46 Q 72 40 74 34" fill="none" stroke="#397B62" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="86" y1="74" x2="86" y2="40" stroke="#2E694F" strokeWidth="1.5" />
      <path d="M 86 55 Q 76 49 74 43 M 86 49 Q 96 43 98 37" fill="none" stroke="#397B62" strokeWidth="1.4" strokeLinecap="round" />
      {/* Seasonal calendar grid */}
      <rect x="118" y="24" width="44" height="38" rx="4" fill="#FFFFFF" stroke="#286E9D" strokeWidth="1.4" />
      <line x1="118" y1="34" x2="162" y2="34" stroke="#286E9D" strokeWidth="1.4" />
      <rect x="124" y="40" width="9" height="7" rx="1" fill="#F8F1E5" stroke="#A77B3C" strokeWidth="1" />
      <rect x="136" y="40" width="9" height="7" rx="1" fill="#EAF4ED" stroke="#397B62" strokeWidth="1" />
      <rect x="148" y="40" width="9" height="7" rx="1" fill="#EAF4ED" stroke="#397B62" strokeWidth="1" />
      <rect x="124" y="50" width="9" height="7" rx="1" fill="#F0F6FB" stroke="#C4D9E8" strokeWidth="1" />
      <rect x="136" y="50" width="9" height="7" rx="1" fill="#F8F1E5" stroke="#A77B3C" strokeWidth="1" />
      {/* Produce basket */}
      <path d="M 124 74 L 156 74 L 151 92 L 129 92 Z" fill="#FBF7EE" stroke="#A77B3C" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M 132 74 Q 140 64 148 74" fill="none" stroke="#A77B3C" strokeWidth="1.4" />
    </svg>
  );
}

/**
 * Case illustration 3: Samuel — Bodaboda rider (motorcycle profile, ledger tag, fuel/repair callout).
 */
export function SamuelBodabodaIllustration({ className = "v3-case-svg" }) {
  return (
    <svg
      viewBox="0 0 180 116"
      className={className}
      role="img"
      aria-label="Illustration of a bodaboda motorcycle operator profile with trip ledger and fuel cost record"
    >
      <rect x="6" y="6" width="168" height="104" rx="8" fill="#F0F6FB" stroke="#C4D9E8" strokeWidth="1" />
      {/* Subtle road line */}
      <line x1="18" y1="88" x2="118" y2="88" stroke="#91A1B0" strokeWidth="1.4" strokeDasharray="6 4" />
      {/* Motorcycle wheels */}
      <circle cx="40" cy="76" r="12" fill="#FFFFFF" stroke="#18364F" strokeWidth="1.6" />
      <circle cx="40" cy="76" r="4" fill="#E6F0F7" stroke="#286E9D" strokeWidth="1.2" />
      <circle cx="96" cy="76" r="12" fill="#FFFFFF" stroke="#18364F" strokeWidth="1.6" />
      <circle cx="96" cy="76" r="4" fill="#E6F0F7" stroke="#286E9D" strokeWidth="1.2" />
      {/* Frame, seat, tank, handlebars */}
      <path d="M 40 76 L 56 54 L 84 54 L 96 76" fill="none" stroke="#18364F" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M 56 54 L 74 70 L 96 76" fill="none" stroke="#286E9D" strokeWidth="1.4" />
      <path d="M 45 48 L 66 48 L 72 54 L 48 54 Z" fill="#E6F0F7" stroke="#286E9D" strokeWidth="1.3" />
      <path d="M 80 42 L 88 42 L 96 76" fill="none" stroke="#18364F" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="94" cy="48" r="3" fill="#FBF7EE" stroke="#A77B3C" strokeWidth="1.2" />
      {/* Trip ledger & fuel tag */}
      <rect x="122" y="24" width="40" height="62" rx="4" fill="#FFFFFF" stroke="#286E9D" strokeWidth="1.4" />
      <text x="128" y="37" fill="#286E9D" fontSize="8" fontFamily="Consolas, monospace" fontWeight="700">TRIPS</text>
      <line x1="128" y1="43" x2="156" y2="43" stroke="#DBE5EC" strokeWidth="1.2" />
      <text x="128" y="54" fill="#397B62" fontSize="8" fontFamily="Consolas, monospace">+FARES</text>
      <text x="128" y="66" fill="#A77B3C" fontSize="8" fontFamily="Consolas, monospace">-FUEL</text>
      <line x1="128" y1="71" x2="156" y2="71" stroke="#18364F" strokeWidth="1.2" />
      <text x="128" y="81" fill="#18364F" fontSize="8" fontFamily="Consolas, monospace" fontWeight="700">=NET</text>
    </svg>
  );
}

/**
 * Neutral household ledger artwork for other scenarios or custom entries.
 */
export function HouseholdLedgerIllustration({ className = "v3-case-svg" }) {
  return (
    <svg
      viewBox="0 0 180 116"
      className={className}
      role="img"
      aria-label="Illustration of a multi-source household accounting ledger"
    >
      <rect x="6" y="6" width="168" height="104" rx="8" fill="#F7F9FB" stroke="#DBE5EC" strokeWidth="1" />
      <rect x="28" y="22" width="124" height="72" rx="5" fill="#FFFFFF" stroke="#286E9D" strokeWidth="1.5" />
      <line x1="28" y1="38" x2="152" y2="38" stroke="#DBE5EC" strokeWidth="1.2" />
      <line x1="76" y1="38" x2="76" y2="94" stroke="#EAF0F4" strokeWidth="1.2" />
      <line x1="116" y1="38" x2="116" y2="94" stroke="#EAF0F4" strokeWidth="1.2" />
      <rect x="36" y="46" width="32" height="6" rx="2" fill="#E6F0F7" />
      <rect x="36" y="58" width="28" height="6" rx="2" fill="#E6F0F7" />
      <rect x="36" y="70" width="34" height="6" rx="2" fill="#EAF4ED" />
      <rect x="84" y="46" width="24" height="6" rx="2" fill="#F8F1E5" />
      <rect x="84" y="58" width="24" height="6" rx="2" fill="#F8F1E5" />
      <rect x="122" y="70" width="22" height="8" rx="2" fill="#397B62" />
      <text x="36" y="33" fill="#18364F" fontSize="9" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700">
        HOUSEHOLD LEDGER
      </text>
    </svg>
  );
}

/**
 * Selects matching case illustration by scenario key / display label.
 */
export function CaseStudyIllustration({ scenarioKey = "", label = "" }) {
  const haystack = `${scenarioKey} ${label}`.toLowerCase();
  if (haystack.includes("wanjiru") || haystack.includes("retail") || haystack.includes("mama mboga")) {
    return <WanjiruTraderIllustration />;
  }
  if (haystack.includes("wanjiku") || haystack.includes("farmer") || haystack.includes("crop")) {
    return <WanjikuFarmerIllustration />;
  }
  if (haystack.includes("samuel") || haystack.includes("boda") || haystack.includes("motorcycle")) {
    return <SamuelBodabodaIllustration />;
  }
  return <HouseholdLedgerIllustration />;
}

/**
 * Interactive financial-flow branch diagram for Slide 07.
 * Visually connects household cash movements to their treatment category.
 */
export function CashFlowBranchDiagram({ selectedCategory = "chama", onSelectCategory }) {
  const branches = [
    {
      id: "earned",
      label: "Earned trade & services",
      treatment: "Enters earned-income ledger",
      color: "#397B62",
      bg: "#EFF6F1",
      border: "#C6DDCD",
      y: 22
    },
    {
      id: "chama",
      label: "Custodial / Chama funds",
      treatment: "Excluded only when verified",
      color: "#286E9D",
      bg: "#F0F6FB",
      border: "#C4D9E8",
      y: 78
    },
    {
      id: "credit",
      label: "Loans & SACCO credit",
      treatment: "Separated from earnings",
      color: "#438C91",
      bg: "#EAF5F5",
      border: "#C4D9E8",
      y: 134
    },
    {
      id: "transfers",
      label: "Remittances & transfers",
      treatment: "Policy & review classification",
      color: "#A77B3C",
      bg: "#FBF7EE",
      border: "#E9D8B8",
      y: 190
    }
  ];

  return (
    <svg
      viewBox="0 0 600 248"
      className="v3-cashflow-branch-svg"
      role="img"
      aria-label="Diagram showing how household cash receipts branch into earned income, custodial chama funds, loans, and remittances"
    >
      {/* Left origin node */}
      <rect x="14" y="74" width="156" height="98" rx="9" fill="#FFFFFF" stroke="#18364F" strokeWidth="1.5" />
      <text x="28" y="99" fill="#286E9D" fontSize="10" fontFamily="Consolas, monospace" fontWeight="700">
        CASH MOVEMENTS
      </text>
      <text x="28" y="124" fill="#18364F" fontSize="16" fontFamily="'Times New Roman', Times, serif" fontWeight="600">
        Money passing
      </text>
      <text x="28" y="143" fill="#18364F" fontSize="16" fontFamily="'Times New Roman', Times, serif" fontWeight="600">
        through accounts
      </text>
      <text x="28" y="160" fill="#6F8293" fontSize="11" fontFamily="Arial, Helvetica, sans-serif">
        Requires explicit label
      </text>

      {branches.map((b) => {
        const isSelected = b.id === selectedCategory;
        const targetMidY = b.y + 22;
        return (
          <g
            key={b.id}
            onClick={() => onSelectCategory?.(b.id)}
            style={{ cursor: onSelectCategory ? "pointer" : "default" }}
          >
            <path
              d={`M 170 123 C 228 123, 224 ${targetMidY}, 272 ${targetMidY}`}
              fill="none"
              stroke={isSelected ? b.color : "#C5D3DE"}
              strokeWidth={isSelected ? "2" : "1.3"}
            />
            <circle cx="272" cy={targetMidY} r="3.5" fill={isSelected ? b.color : "#91A1B0"} />
            <rect
              x="280"
              y={b.y}
              width="304"
              height="44"
              rx="7"
              fill={isSelected ? b.bg : "#FFFFFF"}
              stroke={isSelected ? b.color : b.border}
              strokeWidth={isSelected ? "1.75" : "1.2"}
            />
            <text
              x="294"
              y={b.y + 18}
              fill="#18364F"
              fontSize="13.5"
              fontFamily="Arial, Helvetica, sans-serif"
              fontWeight="700"
            >
              {b.label}
            </text>
            <text
              x="294"
              y={b.y + 34}
              fill={b.color}
              fontSize="11.5"
              fontFamily="Arial, Helvetica, sans-serif"
            >
              {b.treatment}
            </text>
            <text
              x="570"
              y={b.y + 26}
              textAnchor="end"
              fill={isSelected ? b.color : "#91A1B0"}
              fontSize="10.5"
              fontFamily="Consolas, monospace"
              fontWeight="700"
            >
              {isSelected ? "ACTIVE" : "INSPECT →"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
