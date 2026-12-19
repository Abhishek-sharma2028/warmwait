import {
  ArrowRight,
  ArrowUpRight,
  Armchair,
  CalendarClock,
  ChartNoAxesCombined,
  Clock3,
  CloudSnow,
  Hospital,
  ShieldCheck,
  Ticket,
  Waypoints,
} from "lucide-react";
import { Link } from "react-router-dom";
import { SectionHead } from "./ui";

const features = [
  {
    Icon: Clock3,
    title: "Know when to return",
    description:
      "See your place in line and get a return window that adjusts when the schedule changes.",
  },
  {
    Icon: Armchair,
    title: "Find a sheltered seat",
    description:
      "Reserve indoor space for your group, with accessible seating and priority for visitors with nowhere warm to wait.",
  },
  {
    Icon: CloudSnow,
    title: "Plan around the cold",
    description:
      "Help staff adjust return windows and spot shelter shortages as winter conditions change.",
  },
];

export function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <span className="eyebrow hero-kicker">
              <CloudSnow size={16} /> WINTER-READY OUTPATIENT CARE
            </span>
            <h1>
              Wait for your turn,
              <br className="wide-br" /> <em>not in the cold.</em>
            </h1>
            <p>
              Join your outpatient queue from your phone. See when to return and
              get a sheltered seat when one is available.
            </p>
            <div className="actions">
              <Link className="button primary" to="/patient/check-in">
                <Ticket size={19} /> Join a queue <ArrowRight size={17} />
              </Link>
              <Link className="button hero-secondary" to="/patient/status">
                Track my token <ArrowUpRight size={16} />
              </Link>
            </div>
            <div className="hero-note">
              <ShieldCheck size={17} /> Synthetic demo facility · no medical
              details needed
            </div>
          </div>
          <figure className="hero-visual">
            <img
              src="/images/winter-waiting.webp"
              width="1100"
              height="760"
              alt="Two visitors in a warm hospital waiting lounge beside a frost-covered window"
              fetchPriority="high"
            />
            <figcaption>
              <span className="figure-icon">
                <Armchair size={20} />
              </span>
              <span>
                <strong>Sheltered waiting</strong>
                <small>Warm spaces for patients and attendants</small>
              </span>
            </figcaption>
          </figure>
        </div>
      </section>
      <section className="wrap features" id="how-it-works">
        <div className="section-head split-heading">
          <div>
            <span className="eyebrow">HOW WARMWAIT WORKS</span>
            <h2>Less time waiting outside.</h2>
          </div>
          <Link className="text-link" to="/about">
            Explore the workflow <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="grid-three">
          {features.map(({ Icon, title, description }) => (
            <article className="feature" key={title}>
              <span className="feature-icon">
                <Icon size={23} />
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="wrap landing-lab">
        <ChartNoAxesCombined size={30} />
        <div>
          <h2>See what changes when a doctor goes offline.</h2>
          <p>
            Run the same winter scenario against three queue policies in the
            simulation lab.
          </p>
        </div>
        <Link className="button secondary" to="/simulation">
          Open Simulation Lab <ArrowRight size={16} />
        </Link>
      </section>
    </>
  );
}
export function About() {
  return (
    <div className="wrap page">
      <SectionHead
        eyebrow="ABOUT WARMWAIT"
        title="A better way to wait in winter."
      >
        WarmWait helps non-emergency outpatient departments coordinate queues,
        arrival windows and indoor seating.
      </SectionHead>
      <div className="grid-three">
        <article className="panel">
          <Ticket />
          <h2>Check in</h2>
          <p>
            Choose a department and receive a private queue session. Reception
            can create a walk-in token for visitors without smartphones.
          </p>
        </article>
        <article className="panel">
          <CalendarClock />
          <h2>Follow your turn</h2>
          <p>
            Service windows reflect doctor availability and observed
            consultation durations. Staff retain control over clinical priority.
          </p>
        </article>
        <article className="panel">
          <Hospital />
          <h2>Wait somewhere warm</h2>
          <p>
            Staff can reserve seats together for a group. Visitors who have a
            sheltered alternative may receive a suggested return window.
          </p>
        </article>
      </div>
      <div className="about-grid">
        <article className="panel">
          <Waypoints />
          <h2>Architecture</h2>
          <p>
            React → API Gateway → Lambda → DynamoDB. Cognito authenticates
            authorized staff. EventBridge runs reminders and seat
            reconciliation. CloudFront delivers the app from a private S3
            origin.
          </p>
          <Link className="text-link" to="/simulation">
            Explore the simulation <ArrowUpRight size={16} />
          </Link>
        </article>
        <article className="panel">
          <ShieldCheck />
          <h2>Demo scope</h2>
          <p>
            Pinebridge Community Hospital is fictional. Use synthetic aliases.
            WarmWait supports queue operations. For emergency care, contact
            local emergency services or the facility directly.
          </p>
          <p>
            Built for AWS Winter Hacks 2026 by Team Zero Kelvin · Abhishek
            Sharma, Arvind Shekhawat, Kapil Chaudhary, and Niket Malik.
          </p>
        </article>
      </div>
    </div>
  );
}
