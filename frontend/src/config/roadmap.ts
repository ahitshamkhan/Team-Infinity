// Edit this list to update the landing-page roadmap. Order = display order.
// status: "done" | "now" | "next" | "upcoming" | "goal"
export type MilestoneStatus = "done" | "now" | "next" | "upcoming" | "goal";
export type Milestone = {
  no: string;
  title: string;
  when: string;
  status: MilestoneStatus;
  items: string[];
};

export const ROADMAP: Milestone[] = [
  {
    no: "",
    title: "Start Line",
    when: "Sep 2026",
    status: "done",
    items: ["Teams and roles set", "Proposal defended", "Rulebook studied"],
  },
  {
    no: "01",
    title: "Design",
    when: "Sep–Oct 2026",
    status: "done",
    items: [
      "Concept and 3D design",
      "System block diagram",
      "Component selection",
    ],
  },
  {
    no: "02",
    title: "Sourcing",
    when: "Nov–Dec 2026",
    status: "now",
    items: [
      "Controller boards",
      "Motor and battery cells",
      "Sensors and wiring",
    ],
  },
  {
    no: "03",
    title: "Bench Tests",
    when: "Dec 2026–Jan 2027",
    status: "next",
    items: ["Battery pack and BMS", "Motor control (FOC)", "VCU and telemetry"],
  },
  {
    no: "04",
    title: "Chassis and Body",
    when: "Jan–Feb 2027",
    status: "upcoming",
    items: [
      "Mild-steel frame",
      "Composite bodywork",
      "Steering and suspension",
    ],
  },
  {
    no: "05",
    title: "Integration",
    when: "Feb–Mar 2027",
    status: "upcoming",
    items: ["Wiring harness", "Dashboard and diagnostics", "First power-on"],
  },
  {
    no: "06",
    title: "Track Testing",
    when: "Mar–Apr 2027",
    status: "upcoming",
    items: [
      "Efficiency runs",
      "Energy strategy",
      "Driver training and safety checks",
    ],
  },
  {
    no: "07",
    title: "Race Day",
    when: "Apr–May 2027",
    status: "goal",
    items: ["Technical inspection", "Race attempts"],
  },
];
