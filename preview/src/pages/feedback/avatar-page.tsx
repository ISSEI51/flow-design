import { useState } from "react"

import { Avatar, AvatarFallback, AvatarGroup, AvatarImage, getInitials } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

import { Compare, Row, Section } from "../../layout/section"
import { PageHeader } from "../../layout/page-header"
import { useInteractionText } from "../interaction-i18n"
import { landscapeAvatarSource, portraitAvatarSource } from "./demo-avatar-assets"

const sizes = [
  ["xs", "24px"],
  ["sm", "32px"],
  ["default", "40px"],
  ["lg", "48px"],
  ["xl", "64px"],
] as const

export function AvatarPage() {
  const i18nText = useInteractionText()
  const [src, setSrc] = useState(landscapeAvatarSource)
  return (
    <article>
      <PageHeader name="Avatar" lead={i18nText("人物や組織を識別する。円形だけを使う。画像、頭文字、アイコンの順に表示する。")} />

      <Section title={i18nText("大きさ")} lead={i18nText("標準は 40px。")}>
        {sizes.map(([size, px]) => (
          <Row key={size} label={i18nText(px)} note={`size="${size}"`}>
            <Avatar data-testid={`avatar-${size}`} size={size}>
              <AvatarImage src={landscapeAvatarSource} />
              <AvatarFallback>{i18nText("山")}</AvatarFallback>
            </Avatar>
            <Avatar data-testid={`avatar-initial-${size}`} size={size}>
              <AvatarFallback>{getInitials(i18nText("山田 花子"))}</AvatarFallback>
            </Avatar>
            <Avatar size={size}>
              <AvatarFallback />
            </Avatar>
          </Row>
        ))}
      </Section>

      <Section title={i18nText("表示の順番")} lead={i18nText("画像がない場合と、画像の取得に失敗した場合は、頭文字かアイコンを表示する。")}>
        <Row label={i18nText("画像")} note={i18nText("縦横比が違っても円に切り抜く")}>
          <Avatar data-testid="avatar-landscape">
            <AvatarImage src={landscapeAvatarSource} />
            <AvatarFallback>{i18nText("横")}</AvatarFallback>
          </Avatar>
          <Avatar data-testid="avatar-portrait">
            <AvatarImage src={portraitAvatarSource} />
            <AvatarFallback>{i18nText("縦")}</AvatarFallback>
          </Avatar>
        </Row>
        <Row label={i18nText("取得の失敗")} note={i18nText("押すと存在しない画像に切り替わる")}>
          <Avatar data-testid="avatar-switch">
            <AvatarImage src={src} />
            <AvatarFallback>{getInitials("Hanako Yamada")}</AvatarFallback>
          </Avatar>
          <Button
            data-testid="avatar-break"
            variant="secondary"
            size="sm"
            onClick={() => setSrc(src?.includes("missing") ? landscapeAvatarSource : "/avatars/missing.png")}
          >
            {src?.includes("missing") ? i18nText("画像を戻す") : i18nText("画像の取得を失敗させる")}
          </Button>
        </Row>
        <Row label={i18nText("頭文字")} note={i18nText("日本語は先頭の 1 文字、英語は姓名の頭文字。法人格は除く")}>
          {[i18nText("山田 花子"), "Hanako Yamada", i18nText("株式会社北斗システム"), "Taro"].map((n) => (
            <span key={n} className="flex items-center gap-2 text-ui">
              <Avatar data-testid={`avatar-name-${n}`}>
                <AvatarFallback>{getInitials(n)}</AvatarFallback>
              </Avatar>
              {i18nText(n)}
            </span>
          ))}
        </Row>
        <Row label={i18nText("アイコン")} note={i18nText("名前もない場合。人物と組織")}>
          <Avatar>
            <AvatarFallback />
          </Avatar>
          <Avatar>
            <AvatarFallback kind="organization" />
          </Avatar>
        </Row>
      </Section>

      <Section title={i18nText("読み上げ")} lead={i18nText("名前を隣に表示する場合、Avatar は読み上げない。単独の場合は label で名前を付ける。")}>
        <Row label={i18nText("名前と並べる")}>
          <span className="flex items-center gap-3 text-ui" data-testid="avatar-with-name">
            <Avatar>
              <AvatarImage src={portraitAvatarSource} />
              <AvatarFallback>{i18nText("佐")}</AvatarFallback>
            </Avatar>
            {i18nText("佐藤 健")}
          </span>
        </Row>
        <Row label={i18nText("単独")} note={i18nText('label="佐藤 健"')}>
          <Avatar data-testid="avatar-labelled" label={i18nText("佐藤 健")}>
            <AvatarImage src={portraitAvatarSource} />
            <AvatarFallback>{i18nText("佐")}</AvatarFallback>
          </Avatar>
        </Row>
        <Row label={i18nText("画像の alt")} note={i18nText("label がなければ alt を名前にする（shadcn/ui と同じ）")}>
          <Avatar data-testid="avatar-alt">
            <AvatarImage src={portraitAvatarSource} alt={i18nText("佐藤 健")} />
            <AvatarFallback>{i18nText("佐")}</AvatarFallback>
          </Avatar>
        </Row>
        <Row label={i18nText("alt と取得の失敗")} note={i18nText("Fallback に切り替わっても名前は残る")}>
          <Avatar data-testid="avatar-alt-failed">
            <AvatarImage src="/avatars/missing.png" alt={i18nText("山田 花子")} />
            <AvatarFallback>{getInitials(i18nText("山田 花子"))}</AvatarFallback>
          </Avatar>
        </Row>
        <Row label={i18nText("ボタンの中")} note={i18nText("名前はボタンの aria-label に付け、Avatar は装飾にする")}>
          <Button data-testid="avatar-in-button" size="icon" variant="ghost" aria-label={i18nText("佐藤 健のプロフィールを開く")}>
            <Avatar size="sm">
              <AvatarImage src={portraitAvatarSource} />
              <AvatarFallback>{i18nText("佐")}</AvatarFallback>
            </Avatar>
          </Button>
        </Row>
        <Row label={i18nText("リンクの中")} note={i18nText("Avatar だけのリンクは label で名前を付ける")}>
          <a data-testid="avatar-in-link" href="#/avatar?profile" className="rounded-full focus-visible:focus-ring">
            <Avatar label={i18nText("山田 花子のプロフィール")}>
              <AvatarFallback>{getInitials(i18nText("山田 花子"))}</AvatarFallback>
            </Avatar>
          </a>
        </Row>
        <Row label={i18nText("グループ")}>
          <AvatarGroup role="img" aria-label={i18nText("担当者 3 名：山田 花子、佐藤 健、Hanako Yamada")}>
            <Avatar size="sm">
              <AvatarFallback>{getInitials(i18nText("山田 花子"))}</AvatarFallback>
            </Avatar>
            <Avatar size="sm">
              <AvatarImage src={portraitAvatarSource} />
              <AvatarFallback>{i18nText("佐")}</AvatarFallback>
            </Avatar>
            <Avatar size="sm">
              <AvatarFallback>{getInitials("Hanako Yamada")}</AvatarFallback>
            </Avatar>
          </AvatarGroup>
        </Row>
      </Section>

      <Section title={i18nText("良い例と悪い例")}>
        <Compare
          bad={
            <>
              {["bg-[#fde68a]", "bg-[#bfdbfe]", "bg-[#fecaca]"].map((c, i) => (
                <Avatar key={c}>
                  <AvatarFallback className={c}>{[i18nText("山"), i18nText("佐"), "HY"][i]}</AvatarFallback>
                </Avatar>
              ))}
            </>
          }
          badNote={i18nText("人ごとにランダムな背景色を付けている。色に意味がなく、画面が騒がしくなる。")}
          good={
            <>
              {[i18nText("山"), i18nText("佐"), "HY"].map((t) => (
                <Avatar key={t}>
                  <AvatarFallback>{i18nText(t)}</AvatarFallback>
                </Avatar>
              ))}
            </>
          }
          goodNote={i18nText("背景は muted にそろえ、人の区別は名前で行う。")}
        />
      </Section>
    </article>
  )
}
