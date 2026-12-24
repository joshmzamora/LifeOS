"use client";

import type { Task } from "@lifeos/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadAcademicWorkspace } from "@/lib/academics/academic-workspace";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import {
  personalTodoList,
  personalTodoListNames,
  todoCourseName,
  todoTaskList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import {
  createCustomTodoCourse,
  readCustomTodoCourses,
  readPersonalTodoLists,
  readTodoTab,
  writeCustomTodoCourses,
  writePersonalTodoLists,
  writeTodoTab,
  type TodoCourseSection,
  type TodoTab,
} from "@/lib/todos/simple-todo-persistence";

type SetMessage = (text: string | null, transient?: boolean) => void;

export function useSimpleTodoLists(tasks: Task[], setMessage: SetMessage, clearUndo: () => void) {
  const [tab, setTab] = useState<TodoTab>("tasks");
  const [savedPersonalLists, setSavedPersonalLists] = useState<string[]>([]);
  const [newListKind, setNewListKind] = useState<"personal" | "academic">("personal");
  const [customCourses, setCustomCourses] = useState<TodoCourseSection[]>([]);
  const [profileCourses, setProfileCourses] = useState<TodoCourseSection[]>([]);
  const [activeList, setActiveList] = useState<TodoList>("personal");
  const [showAllLists, setShowAllLists] = useState(true);
  const [addingList, setAddingList] = useState(false);
  const [listDraft, setListDraft] = useState("");
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const focusRequestedList = useRef<TodoList | null>(null);
  const [focusRequestVersion, setFocusRequestVersion] = useState(0);
  const listNameInputRef = useRef<HTMLInputElement | null>(null);

  const courses = useMemo<TodoCourseSection[]>(() => {
    const known = new Map([...profileCourses, ...customCourses].map((course) => [course.id, course]));
    for (const task of tasks) {
      const list = todoTaskList(task);
      if (!list?.startsWith("academic:")) continue;
      const id = list.slice("academic:".length);
      const name = todoCourseName(id);
      if (!known.has(id)) known.set(id, { id, code: name, title: name });
    }
    return [...known.values()];
  }, [customCourses, profileCourses, tasks]);

  const personalLists = useMemo(
    () => personalTodoListNames(tasks, savedPersonalLists),
    [savedPersonalLists, tasks],
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const storage = profileLocalStorage();
        const savedTab = readTodoTab(storage);
        if (savedTab) {
          setTab(savedTab);
          writeTodoTab(storage, savedTab);
        }
        setCustomCourses(readCustomTodoCourses(storage));
        setSavedPersonalLists(readPersonalTodoLists(storage));
        setProfileCourses(
          loadAcademicWorkspace(storage).courses.map(({ id, code, title }) => ({ id, code, title })),
        );
      } catch {
        // Remembering view state is optional; To Do still works without local storage.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (addingList) listNameInputRef.current?.focus();
  }, [addingList]);

  function focusComposer(list: TodoList) {
    focusRequestedList.current = list;
    setActiveList(list);
    setShowAllLists(false);
    // A version bump also handles clicking the currently selected section again.
    setFocusRequestVersion(version => version + 1);
  }

  useEffect(() => {
    if (focusRequestedList.current !== activeList) return;
    draftInputRef.current?.focus();
    focusRequestedList.current = null;
  }, [focusRequestVersion, activeList]);

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      writeTodoTab(profileLocalStorage(), nextTab);
    } catch {
      // Keep navigation responsive even if storage is unavailable.
    }
  }

  function openListComposer() {
    setListDraft("");
    setAddingList(true);
  }

  function addList() {
    const title = listDraft.trim();
    if (!title) return;

    try {
      if (newListKind === "personal" && title.toLowerCase() === "personal") {
        focusComposer("personal");
      } else if (newListKind === "personal") {
        const existing = personalLists.find((name) => name.toLowerCase() === title.toLowerCase());
        const name = existing ?? title;
        const next = [...new Set([...personalLists, name])];
        writePersonalTodoLists(profileLocalStorage(), next);
        setSavedPersonalLists(next);
        focusComposer(personalTodoList(name));
      } else {
        const existing = courses.find((course) => course.code.toLowerCase() === title.toLowerCase());
        const course = existing ?? createCustomTodoCourse(title);
        if (!existing) {
          const next = [...customCourses, course];
          writeCustomTodoCourses(profileLocalStorage(), next);
          setCustomCourses(next);
        }
        focusComposer(`academic:${course.id}`);
      }
      setListDraft("");
      setAddingList(false);
    } catch (error) {
      clearUndo();
      setMessage(error instanceof Error ? error.message : "Could not save this list. Try again.");
    }
  }

  function removeList(list: TodoList, label: string) {
    const remaining = tasks.filter((task) => todoTaskList(task) === list);
    if (remaining.length) {
      clearUndo();
      setMessage(remaining.every((task) => task.completed)
        ? `${label} still has finished tasks. Move or delete them under Completed before removing this list.`
        : `Move or delete the tasks in ${label} before removing this list.`);
      return;
    }

    try {
      if (list.startsWith("personal:")) {
        const next = personalLists.filter((name) => personalTodoList(name) !== list);
        writePersonalTodoLists(profileLocalStorage(), next);
        setSavedPersonalLists(next);
      } else {
        const next = customCourses.filter((course) => `academic:${course.id}` !== list);
        writeCustomTodoCourses(profileLocalStorage(), next);
        setCustomCourses(next);
      }
      if (activeList === list) setActiveList("personal");
      clearUndo();
      setMessage(`Removed ${label}.`, true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not remove this list.");
    }
  }

  return {
    tab,
    changeTab,
    courses,
    customCourses,
    personalLists,
    newListKind,
    setNewListKind,
    activeList,
    setActiveList,
    showAllLists,
    setShowAllLists,
    addingList,
    setAddingList,
    listDraft,
    setListDraft,
    draftInputRef,
    listNameInputRef,
    focusComposer,
    openListComposer,
    addList,
    removeList,
  };
}
