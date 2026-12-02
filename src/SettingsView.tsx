import { ArrowRight, ChevronRight, Terminal } from "lucide-react";
import { ArchivePanel } from "./ArchivePanel";
import { CalendarExport } from "./CalendarExportPanel";
import { LocalModelSettings } from "./LocalModelSettings";
import type { LlmCoachConfig } from "./llmCoach";
import { scheduleItems } from "./calendarExport";
import type { CoachState } from "./coach";
import { assessProfile } from "./profileAssessment";
import { CompanionStyleSetting } from "./SessionInputs";

interface SettingsProps {
  state: CoachState;
  day: string;
  offline: boolean;
  llmConfig: LlmCoachConfig;
  restored: (state: CoachState) => void;
  openProfile: () => void;
  revisePlan: () => void;
  notify: (message: string) => void;
}

export function SettingsView({
  state,
  day,
  offline,
  llmConfig,
  restored,
  openProfile,
  revisePlan,
  notify,
}: SettingsProps) {
  const calendarItems = scheduleItems(state, day);
  const timeSlot = state.plan?.input.timeSlot;

  function printAssessment() {
    const assessment = assessProfile(state, day);
    console.table(
      assessment.sections.flatMap((section) =>
        section.items.map((item) => ({
          类别: section.title,
          指标: item.label,
          当前值: item.value,
          状态: {
            recorded: "已记录",
            pending: "待核实",
            missing: "未提供",
          }[item.status],
          已确认: item.confirmedValue ?? "",
          草稿: item.draftValue ?? "",
          评估: item.meaning,
          变化: item.change ?? "",
          来源: item.source,
        })),
      ),
    );
    notify("已输出到浏览器的开发者控制台");
  }

  return (
    <div>
      <section className="paper formstack" aria-labelledby="rest-settings-title">
        <h2 id="rest-settings-title">组间休息</h2>
        <CompanionStyleSetting />
      </section>
      <section className="paper formstack" aria-labelledby="offline-title">
        <h2 id="offline-title">离线状态</h2>
        <p role="status">
          {offline
            ? "已就绪 · 可离线训练"
            : import.meta.env.DEV
              ? "开发模式未启用离线缓存，可在正式版检查离线状态。"
              : "离线内容尚未就绪。请联网重新打开页面后检查。"}
        </p>
      </section>
      <ArchivePanel state={state} day={day} restored={restored} />
      <section className="paper" aria-labelledby="calendar-title">
        <h2 id="calendar-title">日历导出</h2>
        {calendarItems.length ? (
          <CalendarExport
            kind="plan"
            items={calendarItems}
            initialTime={
              timeSlot === "evening"
                ? "19:00"
                : timeSlot === "afternoon"
                  ? "15:00"
                  : "09:00"
            }
          />
        ) : (
          <p>
            暂无可导出的训练安排。确认计划后，可在这里下载后续课次的日历提醒。
          </p>
        )}
      </section>
      <LocalModelSettings config={llmConfig} state={state} day={day} />
      <section className="paper" aria-labelledby="profile-tools-title">
        <h2 id="profile-tools-title">建档与画像</h2>
        <div className="console-actions">
          <button className="secondary" onClick={revisePlan}>
            {state.onboarding
              ? "继续建档"
              : state.plan
                ? "查看建档资料"
                : "开始建档"}
            <ArrowRight size={15} />
          </button>
          <button className="linkbtn" onClick={openProfile}>
            查看测量和训练记录 <ChevronRight size={15} />
          </button>
          <button className="linkbtn" onClick={printAssessment}>
            <Terminal size={15} /> 输出到浏览器控制台
          </button>
        </div>
      </section>
    </div>
  );
}
