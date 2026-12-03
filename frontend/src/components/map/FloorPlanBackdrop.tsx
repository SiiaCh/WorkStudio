export default function FloorPlanBackdrop() {
  return (
    <div className="ws-plan-bg" aria-hidden="true">
      <span className="ws-plan-zone">OPEN SPACE</span>
      <div className="ws-room ws-room-meeting">Meeting room</div>
      <div className="ws-room ws-room-kitchen">Kitchen</div>
      <div className="ws-room ws-room-wc">Restrooms</div>
      <i className="ws-door ws-door-meeting" />
      <i className="ws-door ws-door-kitchen" />
      <i className="ws-door ws-door-wc" />
      <span className="ws-plan-entrance">ENTRANCE</span>
    </div>
  );
}