'use client';
import { useRef, useState } from 'react';
import { Smile, Leaf, Coffee, Circle, Rocket, Lightbulb, Heart, Flag, Star, Check } from 'lucide-react';
import type { DrawingStyle } from '@/lib/types';

const categories = [
  { name: 'Smiles & people', icon: Smile, values: ['😀','😃','😄','😁','😆','😅','😂','🤣','🥰','😍','😇','🙂','🙃','😉','😌','😘','😗','😙','😚','😋','😛','😜','🤪','🤨','🧐','🤓','😎','🤩','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','👹','👺','🤡','💩','👻','💀','☠️','👽','👾','🤖','🎃','😺','😸','😹','😻','😼','😽','🙀','😿','😾','👋','🤚','🖐️','✋','🖖','👌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏'] },
  { name: 'Animals & nature', icon: Leaf, values: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🐤','🦄','🐝','🦋','🐢','🐍','🦖','🐙','🐬','🐳','🐋','🦈','🐊','🐘','🦒','🐎','🌲','🌳','🌴','🌵','🌷','🌹','🌺','🌻','🌼','🌸','🍀','🍁','🍂','🌿','🍄','🌍','🌎','🌏','🌕','🌙','⭐','🌟','✨','⚡','☄️','💥','🔥','🌈','☀️','🌤️','🌧️','⛈️','❄️','🌊'] },
  { name: 'Food & drink', icon: Coffee, values: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🥦','🥕','🌽','🥔','🍞','🥐','🥨','🥯','🥞','🧀','🍗','🥩','🍔','🍟','🍕','🌭','🌮','🌯','🥗','🍜','🍝','🍣','🍱','🍤','🍚','🍙','🍨','🍦','🍰','🎂','🍫','🍿','🍩','🍪','☕','🍵','🥤','🍺','🍻','🥂','🍷'] },
  { name: 'Activities', icon: Circle, values: ['⚽','🏀','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸','🏒','🏏','⛳','🏹','🎣','🥊','🥋','🎽','🛹','⛸️','🎿','🏆','🥇','🥈','🥉','🏅','🎖️','🎗️','🎟️','🎫','🎯','🎳','🎮','🎲','🎰','🎨','🎭','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🎻'] },
  { name: 'Travel & places', icon: Rocket, values: ['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚚','🚜','🛵','🏍️','🚲','✈️','🚀','🚁','🚂','🚆','🚢','⛵','⚓','🚦','🚧','🏠','🏡','🏢','🏦','🏨','🏛️','⛪','🕌','🛕','🏰','🗽','🗼','🌋','⛰️','🏔️','🏖️','🏝️','🏜️','🏕️','🌅','🌇','🌉'] },
  { name: 'Objects', icon: Lightbulb, values: ['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','💽','💾','📷','📹','🎥','📞','☎️','📺','📻','🧭','⏰','⌛','🔋','🔌','💡','🔦','🕯️','🧯','🛢️','💸','💵','💴','💶','💷','💰','💳','💎','⚖️','🔧','🔨','⚒️','🛠️','⛏️','🔩','⚙️','🧱','🧲','🔬','🔭','💊','🩺','📚','📈','📉','📊','📝','📌','📍','🔑','🔒','🔓'] },
  { name: 'Symbols', icon: Heart, values: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','☸️','✡️','☯️','🛐','♈','♉','♊','♋','♌','♍','♎','♏','♐','♑','♒','♓','🆘','⛔','🚫','⭕','❌','✅','⚠️','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','🟤','🔺','🔻','🔶','🔷','💯','💢','💬','🗨️','💭'] },
  { name: 'Flags', icon: Flag, values: ['🏁','🚩','🎌','🏴','🏳️','🏳️‍🌈','🇮🇳','🇺🇸','🇬🇧','🇨🇦','🇦🇺','🇯🇵','🇩🇪','🇫🇷','🇮🇹','🇪🇸','🇧🇷','🇲🇽','🇦🇷','🇨🇭','🇸🇬','🇨🇳','🇰🇷','🇮🇩','🇳🇿','🇿🇦','🇦🇪','🇸🇦','🇸🇪','🇳🇴','🇩🇰','🇫🇮','🇳🇱','🇧🇪','🇦🇹','🇵🇱','🇹🇷','🇬🇷','🇮🇪','🇵🇹'] },
];

export function EmojiPicker({ onEmoji, onIcon }: { onEmoji: (value: string) => void; onIcon: (value: NonNullable<DrawingStyle['icon']>) => void }) {
  const [tab, setTab] = useState<'emoji' | 'icons'>('emoji'), [active, setActive] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  return <div className="emoji-picker">
    <div className="emoji-categories" role="tablist" aria-label="Emoji categories">{categories.map((category, i) => <button key={category.name} role="tab" aria-label={category.name} aria-selected={tab === 'emoji' && active === i} onClick={() => { setTab('emoji'); setActive(i); grid.current?.scrollTo(0, 0); }}><category.icon size={23} strokeWidth={1.3} /></button>)}</div>
    {tab === 'emoji' ? <div className="emoji-scroll" ref={grid}><strong>{categories[active].name}</strong><div className="emoji-grid">{categories[active].values.map(emoji => <button key={emoji} aria-label={`Insert emoji ${emoji}`} title={emoji} onClick={() => onEmoji(emoji)}>{emoji}</button>)}</div></div> : <div className="vector-icon-grid">{(['star', 'check', 'flag', 'smile'] as const).map((name, i) => { const Icon = [Star, Check, Flag, Smile][i]; return <button key={name} role="menuitem" aria-label={['Star', 'Check mark', 'Flag', 'Smile'][i]} onClick={() => onIcon(name)}><Icon size={25} /><span>{['Star', 'Check mark', 'Flag', 'Smile'][i]}</span></button>; })}</div>}
    <div className="emoji-tabs" role="tablist" aria-label="Annotation picker type"><button role="tab" aria-selected={tab === 'emoji'} onClick={() => setTab('emoji')}>Emojis</button><button role="tab" aria-selected={tab === 'icons'} onClick={() => setTab('icons')}>Icons</button></div>
  </div>;
}
