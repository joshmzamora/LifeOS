# Next-generation LifeOS

LifeOS should become a personal operating system, not a calendar with extra cards. The product should continuously turn commitments, workload, routines and context into the smallest useful next decision.

## Product hierarchy

1. **Now** — current commitment, next commitment, leave-by time, and the best use of the current gap.
2. **Today** — fixed commitments plus adaptive meals, study, workouts and recovery.
3. **This week** — workload, deadlines, overload risk and movable work.
4. **Semester** — courses, exams, projects and long-range load that should influence earlier planning.

## Core programs

### First-class integrations
UTD should use the same view/navigation contract as Today, Week, Inbox and Settings. Integration data enriches the rest of LifeOS instead of living only in a campus mini-app. Dining affects meal suggestions, locations affect transition time, UTD events appear in Week, and course/academic data affects workload.

### What Now
Today is action-first. It should answer: what am I doing, what is next, where is it, when must I leave, and what is the best use of the free time before then. The full AI surface is secondary.

### Adaptive scheduler
Fixed events remain constraints. Flexible work is described by policy: frequency, priority, minimum duration, preferred duration/windows, recovery requirements and deadline pressure. The scheduler can move meals, study and workouts when reality changes.

### Academic workload
A course is a first-class entity with meetings, institution, professor, location, resources, assignments, exams, projects and estimated work. Work is spread backward from deadlines instead of waiting for a user to hand-create study blocks.

### Intelligent gaps and transitions
LifeOS should not fill every opening. Gaps are classified by usable length and context. Transition time includes preparation and travel. Short gaps become buffers; medium gaps become bounded tasks/meals; long gaps can become workouts or deep work.

### Interruption-first planning
Done early, running late, skip, move, extend and need-more-time are planning inputs. LifeOS preserves completed work and rebuilds only flexible downstream blocks.

### Universal command interface
Natural language should be available from every major view. Commands describe outcomes ("physics exam Friday", "move gym", "I finished early") and LifeOS resolves them into proposals using the same change/undo system as manual edits.

### Week modes
Week should support both calendar layout and a workload layout showing class hours, planned work, deadline load, workouts, free capacity and overloaded days.

### Morning and evening briefs
Morning surfaces what matters, first commitment, unusual changes and the day’s load. Evening summarizes completed/slipped work and the automatically adjusted tomorrow plan. Briefs remain concise.

### Personalization architecture
The generic core stays reusable. Personal profiles supply initial courses, routines, integrations and preferences. Learned behavior and user-specific rules sit above the shared model, never inside it.

## Implementation rule

Prefer fewer surfaces with better decisions. New intelligence should reduce manual planning and UI density rather than add permanent dashboards. All automated changes should remain explainable, previewable where consequential, undoable, and safe around fixed commitments.
