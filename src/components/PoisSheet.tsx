import type { Anchor, GuidePoi, GuideRecord } from "../lib/guide/types";
import { formatDistance, sortPoisByDistance, type LatLng } from "../lib/geo";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

interface Props {
  guide: GuideRecord;
  position: LatLng | null;
  currentPoiId?: string;
  onSelectPoi: (poi: GuidePoi) => void;
  onAlign: (anchor: Anchor) => void;
  onEdit: () => void;
  onClose: () => void;
}

export function PoisSheet({
  guide,
  position,
  currentPoiId,
  onSelectPoi,
  onAlign,
  onEdit,
  onClose,
}: Props) {
  const rows = sortPoisByDistance(guide.scene.pois, position);
  return (
    <Sheet
      title="攻略点"
      subtitle="GPS 只用来提示“附近”，不参与叠加。点一个攻略点，或直接选它的锚点开始对齐。"
      size="tall"
      onClose={onClose}
      testId="pois-sheet"
    >
      {rows.length === 0 ? (
        <div className="pois-empty">
          <Icon name="location" size={30} />
          <h3>还没有攻略点</h3>
          <p>先在编辑器里添加一个现场点，并给它一张参照图或二维码。</p>
          <button type="button" className="btn btn-primary" onClick={onEdit}>
            去添加攻略点
          </button>
        </div>
      ) : (
        <div className="pois-list">
          {rows.map(({ poi, distanceM }) => {
            const anchors = poi.anchorIds
              .map((id) => guide.anchors.anchors.find((a) => a.id === id))
              .filter((a): a is Anchor => Boolean(a));
            const isCurrent = poi.id === currentPoiId;
            return (
              <article
                key={poi.id}
                className={`poi-sheet-card ${isCurrent ? "current" : ""}`}
                data-testid="poi-sheet-card"
              >
                <button
                  type="button"
                  className="poi-sheet-main"
                  onClick={() => onSelectPoi(poi)}
                  aria-pressed={isCurrent}
                >
                  <span className="poi-sheet-icon">
                    <Icon name={isCurrent ? "camera" : "location"} size={18} />
                  </span>
                  <span className="poi-sheet-text">
                    <strong>
                      {poi.name}
                      {isCurrent && <em>当前</em>}
                    </strong>
                    {poi.description && <span>{poi.description}</span>}
                    {distanceM !== null && (
                      <small>约 {formatDistance(distanceM)} · GPS 粗略距离</small>
                    )}
                    {!poi.gps && <small>未设置 GPS</small>}
                  </span>
                </button>
                <div className="poi-sheet-anchors">
                  {anchors.length === 0 && (
                    <span className="poi-no-anchor">还没有锚点，去编辑器添加参照图。</span>
                  )}
                  {anchors.map((anchor) => (
                    <button
                      key={anchor.id}
                      type="button"
                      className="anchor-chip"
                      onClick={() => onAlign(anchor)}
                      data-testid="poi-anchor-button"
                    >
                      <Icon name={anchor.type === "qr" ? "qr" : "align"} size={15} />
                      {anchor.type === "qr" ? "扫描二维码" : "对齐参照图"}
                      <span>{anchor.hint || (anchor.type === "qr" ? "扫码" : "参照图")}</span>
                    </button>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <div className="sheet-inline-footer">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
          <Icon name="edit" size={15} />
          编辑攻略点和锚点
        </button>
      </div>
    </Sheet>
  );
}
