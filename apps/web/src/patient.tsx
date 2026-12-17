import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Accessibility,
  Armchair,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  Clock3,
  MapPin,
  Ticket,
} from "lucide-react";
import {
  active,
  facilityId,
  queued,
  type CheckIn,
  type Department,
  type Notice,
  type Token,
} from "../../../packages/shared/model";
import type { patientView } from "../../api/src/http";
import {
  api,
  joinQueue,
  newSecret,
  poll,
  readPatient,
  readStaff,
  savePatient,
} from "./api";
import {
  Back,
  Busy,
  Empty,
  Metric,
  Problem,
  SectionHead,
  Status,
  formatTime,
  formatWindow,
  useOnline,
} from "./ui";

type PatientData = ReturnType<typeof patientView>;
type Language = "en" | "hi";
const stateHindi: Record<string, string> = {
  waiting: "प्रतीक्षा में",
  ready: "तैयार",
  delayed: "विलंबित",
  called: "बुलाया गया",
  serving: "परामर्श जारी",
  completed: "पूर्ण",
  cancelled: "रद्द",
};
const noticeHindi: Record<string, string> = {
  created: "आप कतार में शामिल हो गए हैं।",
  estimate: "परामर्श का अनुमान बदल गया है।",
  return: "वापस आने का सुझाया समय नज़दीक है।",
  called: "कृपया रिसेप्शन पर जाएँ।",
  "seat-assigned": "आपके समूह के लिए अंदर सीटें आरक्षित हैं। पुष्टि करें।",
  "seat-released": "सीट का आरक्षण समाप्त हो गया है।",
  "seat-confirmed": "आपकी सीट की पुष्टि हो गई है।",
  "doctor-unavailable": "डॉक्टर अस्थायी रूप से उपलब्ध नहीं हैं।",
  "queue-open": "कतार खुली है।",
  "queue-close": "कतार रुकी हुई है।",
  missed: "आपकी बारी छूट गई। आपकी कतार प्रविष्टि बनी हुई है।",
  completed: "आपका परामर्श पूरा हुआ।",
  started: "आपका परामर्श शुरू हो गया है।",
  cancelled: "आपका टोकन रद्द कर दिया गया।",
  delayed: "बताई गई देरी के बाद कतार में आपकी बारी फिर सक्रिय होगी।",
};
function useLanguage() {
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem("warmwait.lang") === "hi" ? "hi" : "en",
  );
  const choose = (value: Language) => {
    localStorage.setItem("warmwait.lang", value);
    setLanguage(value);
  };
  const t = (en: string, hi: string) => (language === "hi" ? hi : en);
  return { language, choose, t, clock: language === "hi" ? "hi-IN" : "en-IN" };
}
function Languages({
  language,
  choose,
}: {
  language: Language;
  choose: (language: Language) => void;
}) {
  return (
    <div className="segmented" aria-label="Language">
      <button
        type="button"
        aria-pressed={language === "en"}
        onClick={() => choose("en")}
      >
        English
      </button>
      <button
        type="button"
        lang="hi"
        aria-pressed={language === "hi"}
        onClick={() => choose("hi")}
      >
        हिन्दी
      </button>
    </div>
  );
}
export function PatientHome() {
  const l = useLanguage();
  return (
    <div className="wrap page" lang={l.language}>
      <div className="subtoolbar">
        <Back to="/">{l.t("Home", "मुख्य पृष्ठ")}</Back>
        <Languages {...l} />
      </div>
      <SectionHead
        eyebrow={l.t("PATIENT PORTAL", "मरीज़ पोर्टल")}
        title={l.t("Your outpatient visit", "आपकी ओपीडी यात्रा")}
      >
        {l.t(
          "Join a queue or check the status of a token on this device.",
          "कतार में शामिल हों या इस डिवाइस पर अपने टोकन की स्थिति देखें।",
        )}
      </SectionHead>
      <div className="grid-two">
        <Link className="panel link-card" to="/patient/check-in">
          <Ticket />
          <h2>{l.t("Join a queue", "कतार में शामिल हों")}</h2>
          <p>
            {l.t(
              "Choose a department and tell us what your group needs.",
              "विभाग चुनें और अपने समूह की ज़रूरतें बताएँ।",
            )}
          </p>
          <ArrowRight />
        </Link>
        <Link className="panel link-card" to="/patient/status">
          <CalendarClock />
          <h2>{l.t("Track my token", "मेरा टोकन देखें")}</h2>
          <p>
            {l.t(
              "See estimated timing, seats and notifications.",
              "अनुमानित समय, सीटें और सूचनाएँ देखें।",
            )}
          </p>
          <ArrowRight />
        </Link>
      </div>
    </div>
  );
}
export function CheckInPage({ assisted = false }: { assisted?: boolean }) {
  const l = useLanguage();
  const online = useOnline();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [credentials, setCredentials] = useState(() => ({
    key: crypto.randomUUID(),
    secret: newSecret(),
  }));
  const [issued, setIssued] = useState<{
    id: string;
    displayToken: string;
  } | null>(null);
  const facilities = useQuery({
    queryKey: ["facilities"],
    queryFn: () =>
      api<{ facilities: { id: string; name: string }[] }>("/facilities"),
  });
  const [selected, setSelected] = useState<string>(facilityId);
  const departments = useQuery({
    queryKey: ["departments", selected],
    queryFn: () =>
      api<{ departments: Department[] }>(
        "/facilities/" + selected + "/departments",
      ),
    refetchInterval: poll,
  });
  const mutation = useMutation({
    mutationFn: (fields: CheckIn) =>
      joinQueue(
        fields,
        credentials.key,
        credentials.secret,
        assisted ? (readStaff() ?? undefined) : undefined,
      ) as Promise<{ id: string; token: { displayToken: string } }>,
    onSuccess: (result) => {
      if (assisted) {
        setIssued({ id: result.id, displayToken: result.token.displayToken });
        void client.invalidateQueries({ queryKey: ["staff"] });
      } else {
        savePatient({ id: result.id, secret: credentials.secret });
        navigate("/patient/status");
      }
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    mutation.mutate({
      alias: String(fields.get("alias")),
      facilityId: selected,
      departmentId: String(fields.get("department")),
      groupSize: Number(fields.get("size")),
      accessible: fields.has("accessible"),
      alternative: fields.has("alternative"),
      travelMinutes: Number(fields.get("travel")),
      onSite: assisted || fields.get("location") === "onsite",
    });
  }
  return (
    <div className="wrap page narrow" lang={l.language}>
      <div className="subtoolbar">
        <Back to={assisted ? "/staff/queue" : "/patient"}>
          {assisted ? "Queue" : l.t("Patient portal", "मरीज़ पोर्टल")}
        </Back>
        {!assisted && <Languages {...l} />}
      </div>
      <SectionHead
        eyebrow={assisted ? "RECEPTION" : l.t("PATIENT CHECK-IN", "मरीज़ चेक-इन")}
        title={
          assisted
            ? "Register a walk-in"
            : l.t("Join an outpatient queue", "ओपीडी कतार में शामिल हों")
        }
      >
        {assisted
          ? "Create a token and tell the visitor their display number."
          : l.t(
              "Use a demo alias. We’ll save the private token session on this device.",
              "डेमो नाम का उपयोग करें। निजी टोकन सत्र इस डिवाइस पर सहेजा जाएगा।",
            )}
      </SectionHead>
      {issued ? (
        <div className="panel">
          <Status value="ready">Walk-in registered</Status>
          <h2>{issued.displayToken}</h2>
          <p>
            Give the visitor this display number and ask them to follow
            announcements at reception.
          </p>
          <div className="actions">
            <Link className="button primary" to="/staff/queue">
              Open queue
            </Link>
            <button
              className="button secondary"
              onClick={() => {
                setCredentials({
                  key: crypto.randomUUID(),
                  secret: newSecret(),
                });
                setIssued(null);
                mutation.reset();
              }}
            >
              Register another
            </button>
          </div>
        </div>
      ) : (
        <form className="panel form" onSubmit={submit}>
          <Problem
            error={facilities.error ?? departments.error ?? mutation.error}
            fallback={
              l.language === "hi"
                ? l.t("Please try again.", "अनुरोध पूरा नहीं हुआ। फिर कोशिश करें।")
                : undefined
            }
          />
          <div className="form-grid">
            <label>
              {l.t("Facility", "अस्पताल")}
              <select
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                required
              >
                {facilities.data?.facilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                )) ?? (
                  <option value={facilityId}>
                    {l.t("Loading facility…", "अस्पताल लोड हो रहा है…")}
                  </option>
                )}
              </select>
            </label>
            <label>
              {l.t("Department", "विभाग")}
              <select name="department" required defaultValue="">
                <option value="" disabled>
                  {l.t("Choose a department", "विभाग चुनें")}
                </option>
                {departments.data?.departments.map((d) => (
                  <option key={d.id} value={d.id} disabled={!d.open}>
                    {l.language === "hi" ? d.hindi : d.name}
                    {d.open ? "" : l.t(" · Closed", " · बंद")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {l.t("Patient alias", "मरीज़ का डेमो नाम")}
              <input
                name="alias"
                required
                minLength={2}
                maxLength={40}
                autoComplete="off"
                placeholder={l.t("e.g. Asha Demo", "जैसे आशा डेमो")}
              />
            </label>
            <label>
              {l.t("People in your group", "समूह में लोग")}
              <input
                name="size"
                type="number"
                min={1}
                max={5}
                required
                defaultValue={1}
              />
            </label>
            <label>
              {l.t("Minutes to reach reception", "रिसेप्शन तक पहुँचने में मिनट")}
              <input
                name="travel"
                type="number"
                min={0}
                max={45}
                defaultValue={5}
                required
              />
            </label>
            {!assisted && (
              <label>
                {l.t("Where are you now?", "आप अभी कहाँ हैं?")}
                <select name="location" defaultValue="onsite">
                  <option value="onsite">
                    {l.t("At the hospital", "अस्पताल में")}
                  </option>
                  <option value="away">
                    {l.t("Away from the hospital", "अस्पताल से दूर")}
                  </option>
                </select>
              </label>
            )}
          </div>
          <label className="check">
            <input name="accessible" type="checkbox" />
            <Accessibility size={18} />
            {l.t(
              "My group needs an accessible seat",
              "मेरे समूह को सुलभ सीट चाहिए",
            )}
          </label>
          <label className="check">
            <input name="alternative" type="checkbox" />
            <Armchair size={18} />
            {l.t(
              "I have somewhere sheltered to wait",
              "मेरे पास प्रतीक्षा के लिए सुरक्षित अंदरूनी जगह है",
            )}
          </label>
          <button
            className="button primary align-start"
            disabled={
              !online ||
              mutation.isPending ||
              !facilities.data ||
              !departments.data
            }
          >
            {mutation.isPending
              ? l.t("Creating token…", "टोकन बन रहा है…")
              : assisted
                ? "Create walk-in token"
                : l.t("Create my queue token", "मेरा कतार टोकन बनाएँ")}{" "}
            <ArrowRight size={17} />
          </button>
        </form>
      )}
    </div>
  );
}
export function PatientStatus({
  notificationsOnly = false,
}: {
  notificationsOnly?: boolean;
}) {
  const l = useLanguage();
  const online = useOnline();
  const [session, setSession] = useState(readPatient);
  const [delayMinutes, setDelay] = useState(5);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const client = useQueryClient();
  const key = ["patient", session?.id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api<PatientData>("/tokens/" + session!.id, {
        token: session!.secret,
        signal,
      }),
    enabled: !!session,
    refetchInterval: poll,
  });
  const mutation = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api<PatientData>("/tokens/" + session!.id + "/" + path, {
        token: session!.secret,
        method: "POST",
        body,
      }),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      setConfirmCancel(false);
    },
  });
  const action = (path: string, body?: unknown) => () =>
    mutation.mutate({ path, body });
  const data = query.data;
  const noticeList = (notices: Notice[]) =>
    notices.length ? (
      <ul className="notifications">
        {notices.map((n) => (
          <li key={n.id}>
            <span className={"notice-icon " + (n.ack ? "read" : "")}>
              <Bell size={16} />
            </span>
            <div>
              <strong>
                {l.language === "hi"
                  ? (noticeHindi[n.type] ?? n.message)
                  : n.message}
              </strong>
              <small>{formatTime(n.at, l.clock)} IST</small>
            </div>
            {!n.ack && (
              <button
                className="button secondary compact"
                disabled={!online || mutation.isPending}
                onClick={action("notifications/" + n.id + "/ack")}
              >
                {l.t("Acknowledge", "स्वीकार करें")}
              </button>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <Empty>{l.t("No notifications yet.", "अब तक कोई सूचना नहीं है।")}</Empty>
    );
  const current = online && !query.isError;
  const isActive = data && active(data.token as Token);
  const waiting = data && queued(data.token as Token);
  return (
    <div className="wrap page patient-status" lang={l.language}>
      <div className="subtoolbar">
        <Back to="/patient">{l.t("Patient portal", "मरीज़ पोर्टल")}</Back>
        <Languages {...l} />
      </div>
      <SectionHead
        eyebrow={l.t("PATIENT PORTAL", "मरीज़ पोर्टल")}
        title={
          notificationsOnly
            ? l.t("Notifications", "सूचनाएँ")
            : l.t("Your queue status", "आपकी कतार की स्थिति")
        }
      >
        {l.t(
          "Consultation and return windows are estimates. Follow instructions from reception.",
          "परामर्श और वापसी के समय अनुमानित हैं। रिसेप्शन के निर्देशों का पालन करें।",
        )}
      </SectionHead>
      {!session && (
        <div className="panel">
          <Ticket />
          <h2>
            {l.t("No token on this device", "इस डिवाइस पर कोई टोकन नहीं है")}
          </h2>
          <p>
            {l.t(
              "Join your department queue to receive a private token.",
              "निजी टोकन पाने के लिए अपने विभाग की कतार में शामिल हों।",
            )}
          </p>
          <Link to="/patient/check-in" className="button primary">
            {l.t("Join a queue", "कतार में शामिल हों")} <ArrowRight size={17} />
          </Link>
        </div>
      )}
      {query.isLoading && (
        <Busy text={l.t("Loading your token…", "टोकन लोड हो रहा है…")} />
      )}
      {(query.error || mutation.error) && (
        <Problem error={query.error ?? mutation.error} />
      )}
      {session && !data && query.isError && (
        <button
          className="button secondary"
          onClick={() => {
            savePatient(null);
            setSession(null);
          }}
        >
          {l.t("Clear this session", "यह सत्र हटाएँ")}
        </button>
      )}
      {data && (
        <>
          <div className="status-intro">
            <div>
              <small>{l.t("QUEUE TOKEN", "कतार टोकन")}</small>
              <strong className="token-number">
                {data.token.displayToken}
              </strong>
              <span>
                {l.language === "hi"
                  ? data.department.hindi
                  : data.department.name}{" "}
                · {data.facility.name}
              </span>
            </div>
            <Status value={data.token.status}>
              {l.language === "hi"
                ? stateHindi[data.token.status]
                : data.token.status}
            </Status>
          </div>
          {!notificationsOnly && (
            <>
              <div className="grid-three status-metrics" aria-live="polite">
                <Metric
                  label={l.t("Patients ahead", "आगे के मरीज़")}
                  value={current && waiting ? data.token.prediction.ahead : "—"}
                />
                <Metric
                  label={l.t(
                    "Estimated consultation · IST",
                    "अनुमानित परामर्श · IST",
                  )}
                  value={
                    current
                      ? formatWindow(data.token.prediction.window, l.clock)
                      : "—"
                  }
                  detail={
                    data.token.prediction.source === "configured fallback"
                      ? l.t(
                          "Based on the department default",
                          "विभाग के सामान्य समय पर आधारित",
                        )
                      : undefined
                  }
                />
                <Metric
                  label={l.t("Suggested return · IST", "सुझाया वापसी समय · IST")}
                  value={
                    current
                      ? formatWindow(
                          data.token.prediction.returnWindow,
                          l.clock,
                        )
                      : "—"
                  }
                />
              </div>
              <div className="grid-two">
                <article className="panel">
                  <div className="panel-title">
                    <Armchair size={20} />
                    <h2>{l.t("Sheltered waiting", "अंदर प्रतीक्षा")}</h2>
                  </div>
                  {data.token.seatIds.length ? (
                    <>
                      <p>
                        <strong>
                          {data.zone?.name} · {data.token.seatIds.join(", ")}
                        </strong>
                      </p>
                      <p>{data.zone?.location}</p>
                      <p>
                        {data.token.seatConfirmed
                          ? l.t("Seat confirmed", "सीट की पुष्टि हो गई")
                          : l.t("Reserved until", "आरक्षित समय") +
                            " " +
                            formatTime(data.token.reservedUntil ?? 0, l.clock) +
                            " IST"}
                      </p>
                      <div className="actions">
                        {!data.token.seatConfirmed && (
                          <>
                            <button
                              className="button primary compact"
                              disabled={!current || mutation.isPending}
                              onClick={action("seat/confirm")}
                            >
                              {l.t("Confirm seat", "सीट की पुष्टि करें")}
                            </button>
                            <button
                              className="button secondary compact"
                              disabled={!current || mutation.isPending}
                              onClick={action("seat/decline")}
                            >
                              {l.t("Decline", "अस्वीकार करें")}
                            </button>
                          </>
                        )}
                        <button
                          className="button secondary compact"
                          disabled={!current || mutation.isPending}
                          onClick={action("seat/release")}
                        >
                          {l.t("Release seat", "सीट छोड़ें")}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p>
                      {l.t(
                        "No seats assigned. If you need shelter, check with reception.",
                        "सीट आवंटित नहीं है। अंदर जगह चाहिए तो रिसेप्शन से संपर्क करें।",
                      )}
                    </p>
                  )}
                </article>
                <article className="panel">
                  <div className="panel-title">
                    <MapPin size={20} />
                    <h2>{l.t("Reception and doctors", "रिसेप्शन और डॉक्टर")}</h2>
                  </div>
                  <p>
                    {data.queueOpen
                      ? l.t("Department queue is open.", "विभाग की कतार खुली है।")
                      : l.t(
                          "Department queue is paused or closed.",
                          "विभाग की कतार रुकी है या बंद है।",
                        )}
                  </p>
                  {data.doctors.map((d) => (
                    <div className="doctor-line" key={d.id}>
                      {d.name}
                      <Status value={d.available ? "available" : "unavailable"}>
                        {d.available
                          ? l.t("Available", "उपलब्ध")
                          : l.t("Unavailable", "अनुपलब्ध")}
                      </Status>
                    </div>
                  ))}
                </article>
              </div>
              {isActive && (
                <div className="panel patient-actions">
                  <div className="panel-title">
                    <Clock3 size={20} />
                    <h2>
                      {l.t("Update your visit", "अपनी यात्रा की स्थिति बदलें")}
                    </h2>
                  </div>
                  <div className="actions">
                    {waiting && (
                      <>
                        <button
                          className="button secondary"
                          disabled={!current || mutation.isPending}
                          onClick={action("arrive")}
                        >
                          <Check size={16} />
                          {l.t("I’ve arrived", "मैं पहुँच गया/गई हूँ")}
                        </button>
                        <button
                          className="button secondary"
                          disabled={!current || mutation.isPending}
                          onClick={action("ready")}
                        >
                          {l.t("I’m ready", "मैं तैयार हूँ")}
                        </button>
                        <label className="delay-label">
                          {l.t("Delay minutes", "देरी के मिनट")}
                          <input
                            type="number"
                            min={1}
                            max={45}
                            value={delayMinutes}
                            onChange={(e) => setDelay(Number(e.target.value))}
                          />
                        </label>
                        <button
                          className="button secondary"
                          disabled={
                            !current ||
                            mutation.isPending ||
                            delayMinutes < 1 ||
                            delayMinutes > 45
                          }
                          onClick={action("delay", { minutes: delayMinutes })}
                        >
                          {l.t("Report delay", "देरी बताएँ")}
                        </button>
                        {!data.token.seatConfirmed && (
                          <button
                            className="button secondary"
                            disabled={!current || mutation.isPending}
                            onClick={action("presence", {
                              presence: "outdoor",
                            })}
                          >
                            {l.t(
                              "I’m waiting outside",
                              "मैं बाहर प्रतीक्षा कर रहा/रही हूँ",
                            )}
                          </button>
                        )}
                      </>
                    )}
                    {data.token.status !== "serving" && (
                      <button
                        className="button danger"
                        disabled={!current || mutation.isPending}
                        onClick={() => setConfirmCancel(true)}
                      >
                        {l.t("Cancel token", "टोकन रद्द करें")}
                      </button>
                    )}
                  </div>
                  {confirmCancel && (
                    <div
                      className="confirm-box"
                      role="group"
                      aria-label={l.t(
                        "Confirm cancellation",
                        "रद्द करने की पुष्टि",
                      )}
                    >
                      <p>
                        {l.t(
                          "Cancel this queue token and release any reserved seats?",
                          "यह कतार टोकन रद्द करें और आरक्षित सीटें छोड़ें?",
                        )}
                      </p>
                      <div className="actions">
                        <button
                          className="button danger"
                          disabled={!current || mutation.isPending}
                          onClick={action("cancel")}
                        >
                          {l.t("Confirm cancellation", "रद्द करने की पुष्टि")}
                        </button>
                        <button
                          className="button secondary"
                          onClick={() => setConfirmCancel(false)}
                        >
                          {l.t("Keep token", "टोकन रखें")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          <section className="panel">
            <div className="panel-title">
              <Bell size={20} />
              <h2>{l.t("Notifications", "सूचनाएँ")}</h2>
            </div>
            {noticeList(data.token.notices)}
            {notificationsOnly ? (
              <Link className="text-link" to="/patient/status">
                {l.t("Back to queue status", "कतार की स्थिति पर लौटें")}
              </Link>
            ) : (
              <Link className="text-link" to="/patient/notifications">
                {l.t("Open notification history", "सूचना इतिहास खोलें")}
              </Link>
            )}
          </section>
          <p className="muted sync-line">
            {current
              ? l.t("Live status checked", "लाइव स्थिति की जाँच")
              : l.t("Last known information", "अंतिम ज्ञात जानकारी")}{" "}
            · {formatTime(query.dataUpdatedAt, l.clock)} IST
          </p>
        </>
      )}
    </div>
  );
}
