import type { Topic } from "../../api/client";
import type { JSX } from "@solidjs/web";
import styles from "./Topics.module.css";

export default function TopicChip(props: {
  name: string;
  colors: Topic["colors"];
  icon?: JSX.Element;
}) {
  return (
    <span
      class={["ui-badge", styles.chip]}
      style={{
        "--topic-light-background": props.colors.light.background,
        "--topic-light-text": props.colors.light.text,
        "--topic-dark-background": props.colors.dark.background,
        "--topic-dark-text": props.colors.dark.text,
      }}
    >
      {props.icon}
      {props.name}
    </span>
  );
}
