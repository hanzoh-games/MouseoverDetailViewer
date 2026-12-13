// ==UserScript==
// @name         Mouseover Detail Viewer
// @namespace    https://github.com/hanzoh-games/MouseoverDetailViewer
// @version      1.5.0
// @description  Path of Exile trade: hover a line that names a passive, keystone, skill or buff to see its effects, and open POEDB with one click. / Path of Exile のトレード画面で、パッシブ名・キーストーン名・スキル名・バフ名が入った行にマウスカーソルを重ねると、その効果を表示します。POEDB もボタン1つで開けます。
// @author       hanzoh-games
// @license      MIT
// @match        https://*.pathofexile.com/trade*
// @match        https://pathofexile2.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      raw.githubusercontent.com
// @connect      api.github.com
// @connect      repoe-fork.github.io
// @connect      go-pob-data.pages.dev
// @run-at       document-idle
// @homepageURL  https://github.com/hanzoh-games/MouseoverDetailViewer
// @supportURL   https://github.com/hanzoh-games/MouseoverDetailViewer/issues
// @updateURL    https://raw.githubusercontent.com/hanzoh-games/MouseoverDetailViewer/main/MouseoverDetailViewer.user.js
// @downloadURL  https://raw.githubusercontent.com/hanzoh-games/MouseoverDetailViewer/main/MouseoverDetailViewer.user.js
// ==/UserScript==

// This script reads the text shown on the trade page and shows the effects of the named passive, keystone or skill.
// It never searches, buys or sells. The game data is not included: the user's browser downloads it
// from RePoE (https://github.com/repoe-fork), the official skill tree export
// (https://github.com/grindinggear/skilltree-export) and, for the item texts of POE2, go-pob-data
// (https://github.com/Vilsol/go-pob-data) when the user presses "Update data".

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Settings (values and texts are kept here so they can be changed in one place)
  // ---------------------------------------------------------------------------
  const CONFIG = {
    checkIntervalHours: 24, // how often to check for new data (GitHub allows 60 API calls per hour without login)
    popupMaxWidth: 460, // px
    // The popup is shown left of the item's lines (over the item's picture), so that it covers no line (nor the item's
    // name and properties), with its bottom just above the hovered line (popupAbove; where there is no room above the
    // line, its top just below it). Where that is too narrow, a tall popup may cover other items' lines, then the left end
    // of a longer line of the hovered item; never the hovered line. Where it does not fit left of the hovered line (less
    // than popupSideMinWidth px, or taller than the screen even in two columns), it is shown just above or below the
    // hovered line instead.
    popupAbove: true, // first just above the hovered line (false: first just below it)
    popupSideGap: 8, // px between the popup and the lines on its right
    popupSideMinWidth: 260, // px
    itemLineGap: 40, // px: lines further apart than this are of different items (see itemRows)
    // a popup of several parts (the six Blood Shrine buffs) that is taller than the screen left of the lines, or
    // (below or above the line) that fits neither below nor above the line, is shown in two columns; below or above the
    // line also in three, when two are not enough and the page is at least popupThreeColumnsFrom px wide
    popupColumnsMaxWidth: 940, // px, of two columns (below or above the line)
    popupThreeColumnsFrom: 1150,
    popupColumnGap: 12, // px between the columns
    popupMinFontSize: 10, // px: a popup that is taller than the page even then gets smaller letters, down to this
    popupGap: 4, // px between the hovered line and the popup
    screenMargin: 8, // px kept free at the screen edges
    hoverDelayMs: 80, // wait before showing, so moving the mouse across lines does not flicker
    // POE2: the trade site's data of the items, for the skills that they grant (see itemSkill): items per request (the site's
    // most), how long a hover waits for the data before it shows the skill's description alone (ms), and how long no request
    // is sent after the site refused one for too many requests (if it does not say) and after another failure (s)
    itemData: { batch: 10, waitMs: 1500, retrySec: 60, failSec: 10 },
    // pathofexile2.com: how often the page's address is looked at (ms). The site changes the address without loading the
    // page again (see watchPage).
    watchPageMs: 300,
    doneMessageMs: 4000, // how long "Updated" stays on the button
    buttonBlinkMs: 1000, // the button blinks while it waits to be pressed: half of this time in its blink colors
    parallelDownloads: 6, // files downloaded at the same time
    downloadTries: 3, // how often a file is tried when the connection fails
    downloadRetryMs: 1500, // the time between these tries
    historyMax: 200, // updates kept in the update history (the oldest are dropped)
    // the list of the names that an update no longer shows, and the update history (bottom right of the screen)
    historyPanel: { width: 420, bottom: 52, listMaxHeight: 60 }, // px, px from the screen bottom, % of the screen height
    colors: {
      background: '#0d0d0d',
      border: '#6b5530',
      name: '#c8b47a',
      effect: '#8888ff',
      reminder: '#8f8f8f',
      note: '#d6a35c',
      buttonBackground: '#1d1d1d',
      buttonText: '#e6d3a3',
      buttonBlinkBackground: '#f0b940',
      buttonBlinkText: '#1d1d1d',
    },
    fontSize: 14, // px
    maxLinesPerStat: 8, // longest stat text (in lines) when turning English text into Japanese
    looseTemplateMaxUses: 20, // a line form used by fewer cluster passives than this (e.g. "Adds {0}") is also used
                                   // by other mods, so it only shows a popup when the name is found
    keystoneNameMaxWords: 5, // an English keystone line of this many words or fewer is only the name ("Avatar of Fire")
    // the game's texts (ClientStrings) that make the lines of the tree that are in no item text (see treeLines)
    treeTexts: ['ModGrantsEffectWithLevel', 'ModGrantsEffect', 'PassiveNodeGrantsPassivePoint', 'PassiveNodeGrantsPassivePoints'],
    // the game's texts that hold another item line ("While a Unique Enemy is in your Presence, {0}")
    lineFrames: ['InfluenceStatConditionPresenceUniqueMonster', 'InfluenceStatConditionPresenceCelestialBoss',
      'StatDescripotionTreeExpansionJewelGrantedSmallStat', 'ModStatJewelAddToSmall', 'ModStatJewelAddToNotable'],
    // the game's texts of items that have a skill ("Grants Level {1} {0}", "Uses level {1} {0}")
    grantTexts: ['ModGrantsEffectWithLevel', 'BrequelGraftSkillString'],
    // Names found anywhere in a hovered line (keystones, skills). A skill name that the English item text also writes
    // in lower case ("ignite", "ambush") is an ordinary word there, so it is not looked for (on the Japanese page: the
    // same skill's Japanese name). exclude, keep and skipIf are the hand check of every line of the data of 2026-12 in
    // both languages; names that later data adds are decided by the rule alone, so these lists are not added to.
    nameScan: {
      minLength: { ja: 3, en: 3 }, // shorter names ("亀裂") are parts of other words
      // also other game words, though not written in lower case (Blight: the league), so they would show the wrong effect
      exclude: {
        ja: ['ブライト', '感電領域', 'ポータル', 'アンブッシュ'],
        en: ['Blight', 'Ignite', 'Portal', 'Ambush', 'Reflection', 'Shocked Ground'],
      },
      keep: { ja: [], en: [] }, // written in lower case too, but the item lines mean the skill
      // a name followed by one of these words is part of another game word ("Frenzy Charge", "Fireball Towers")
      notBefore: { ja: [], en: ['Charge', 'Charges', 'Tower', 'Towers', 'Encounter', 'Encounters', 'Scroll', 'Scrolls'] },
      // a name is not looked at in a line like this ("Power, Frenzy and Endurance Charges" are charges, not the skill)
      skipIf: {
        ja: {
          ショックウェーブ: 'ショックウェーブ(はエリア内|の繰り返し)',
          ヘイスト: 'ヘイスト完了時',
          ライトニングボルト: 'ライトニングボルト(の投射物|を放つ)',
          フレンジー: 'マラカイの|フレンジーまたはエンデュランスチャージ',
          スペクトラルスロー: 'スペクトラルスロー(は\\+?\\d+回連鎖|が放つシャード)', // Spectral Shield Throw
        },
        en: {
          Frenzy: '(Power|Endurance)(,| or| and)|(,| or| and) (Power|Endurance)',
          'Lightning Bolt': 'Lightning Bolts strike',
          Affliction: 'an Affliction',
          Arc: 'in an Arc',
          Shockwave: 'Shockwave (deals|Repeats)',
          Tornado: 'Dance in the White',
          Wither: 'Inflict Wither|Wither (on Hit|Enemies|on you|Debuff)',
        },
      },
      formMinFixed: 4, // a line form found by its names needs at least this many fixed letters
      // letters that may not touch a found name (so "フレンジー" is not found in "フレンジーチャージ")
      boundary: { ja: 'ァ-ヶー・A-Za-z', en: "A-Za-z'\\-" },
    },
    // Buffs, states, charges and grounds named in a line ("猛攻", "Onslaught"): the effects from the game's buff data.
    // The Japanese name in the buff data can differ from the item text ("アーケーンサージ" / "アーケインサージ"), so the
    // buff is found in the English text of the same line, on both pages.
    buffScan: {
      // A buff found by its English name is shown when the data marks it as shown in the game (not invisible), its
      // English text says more than its name (at least minTextWords other words: "Frozen solid" does not), and the
      // English item text never writes its name in lower case (an ordinary word: "on death"). A line naming
      // "<family> buff" shows every buff named "<family> of ..." ("Gain a random Blood Shrine buff every 10 seconds";
      // the ordinary "random Shrine buff" is not a family: the data does not say which shrines it gives).
      // exclude, keep, alias and skipIf are the hand check of every line of the data of 2026-12; names that later data
      // adds are decided by these rules alone, so the lists are not added to.
      minTextWords: 2,
      textStopWords: ['you', 'are', 'been', 'being', 'have', 'has', 'had', 'the', 'and', 'your', 'from', 'with', 'while',
        'when', 'its', 'that', 'this', 'for', 'not'],
      // shown by the rules, but general words that are also a buff's name ("Fire Damage"), a text that only repeats the
      // name ("Frozen": "凍結している"), or a text about something else ("Burning" is the burning from Herald of Ash)
      exclude: [
        'Critical Strike Chance', 'Critical Strike Multiplier', 'Fire Damage', 'Cold Damage', 'Lightning Damage', 'Fire',
        'Attack and Cast Speed', 'Mana Cost', 'Converted', 'Death', 'Immunity', 'Imprisoned', 'Item Rarity', 'Light',
        'Darkness', 'Stone', 'Blight', 'Tincture', 'Focused', 'Reflection', 'Ambush', 'Chained', 'Restore', 'Bark',
        'Delirious', 'Insanity', 'Instability', 'Rats', 'Burning', 'Life Leech', 'Mana Leech', 'Energy Shield Leech',
        'Life Regeneration', 'Mana Regeneration', 'Energy Shield Regeneration', 'Diamond Flask', 'Bismuth Flask',
        'Amethyst Flask', 'Frozen', 'Ignited', 'Chilled', 'Poisoned', 'Petrified', 'Petrification', 'Stone Gaze',
        'Ghost Shroud', 'Gale Force', 'Overwhelm', 'Drowning', 'Flesh', 'Doomed', 'Balance', 'Sandstorm', 'Effigy', 'Plague',
        'Remnant of Corruption',
      ],
      // hidden by the rules, but the item lines mean the buff
      keep: ['Rage', 'Taunted', 'Divine Charge', 'Desecrated Ground', 'Decay', 'Union of Souls', 'Shrouded Shrine',
        'Skeletal Shrine'],
      // other words that the lines use for a buff
      alias: { Wither: 'Withered', 'Impale Effect': 'Impaled' },
      // a name is not looked at in a line like this
      skipIf: { en: { Rage: 'Bestial Rage' } },
      minLength: 3,
    },
    // POE2: the words that the item texts mark and the game explains (its table KeywordPopups). They are all shown but the
    // ones of exclude (the table's ids): ordinary words, and words that every game has. The list is the hand check of every
    // word of the data of 2026-12 (also the words that 1.0 added); the words that later data adds are shown.
    wordScan: {
      exclude: [
        // the values of characters, items and monsters
        'EnergyShield', 'Armour', 'Evasion', 'Resistances', 'MaximumResistances', 'UncappedResist', 'Accuracy',
        'Strength', 'Dexterity', 'Intelligence', 'Attributes', 'Block', 'ChanceToBlock', 'OvercappedBlock',
        'SkillSpeed', 'CooldownRecovery', 'LightRadius', 'StunThreshold', 'EnemyStunThreshold', 'StunRecovery',
        'FreezeThreshold', 'AilmentThreshold', 'ItemArmour', 'ItemEvasion', 'ItemEnergyShield', 'ESRecharge',
        'ESRechargeRate', 'FasterESRechargeStart', 'LifeRecharge', 'MonsterExtraEvasion1', 'MonsterExtraArmour1',
        'MonsterRarity', 'ArmourPenalties', 'Exploration', 'AddedAttackTime',
        // damage and attacks
        'Hit', 'Attack', 'Spell', 'Critical', 'CriticalDamageBonus', 'RerollCrit', 'Physical', 'Fire', 'Cold',
        'Lightning', 'Chaos', 'ElementalDamage', 'DamageTypes', 'Melee', 'Projectile', 'Penetration',
        'IgnoreResistances', 'Conversion', 'UnarmedDamage', 'UnarmedAttack', 'Unarmed', 'DefaultAttackDamage',
        'BaseSkillAttackTime', 'MeleeSplash', 'Stun', 'Ailments', 'AilmentApplication', 'AilmentSpread', 'Contributes',
        'Burning', 'Overkill', 'KillingBlow', 'DamageAbsorption', 'ResistedBy', 'Knockback', 'ExpectedKnockback',
        'RetaliateAgainstAll', 'ThornsRetaliation', 'BooleanDamageRoll', 'TakeManaCostAsDamage', 'ConquerorsDamageFire',
        'ConquerorsDamageLightning', 'ConquerorsDamageCold',
        // kinds of items
        'Mace', 'Crossbow', 'Quarterstaff', 'Spear', 'Sword', 'Axe', 'Bow', 'Claw', 'Dagger', 'Flail', 'Sceptre',
        'Staff', 'Wand', 'Talisman', 'Trap', 'Shield', 'Buckler', 'Focus', 'Quiver', 'Flask', 'Jewel', 'BasicJewel',
        'Rune', 'Tablet', 'SupportGem', 'ConnectedGem', 'Equipped', 'Equipment', 'EquipArmour', 'Jewellery',
        'DualWield', 'WeaponSets', 'BaseType', 'UniqueCulture', 'Quality', 'Rarity', 'ItemRarity', 'ParryingShield',
        'TowerShield', 'Targe', 'CrestShield', 'Bladed',
        // skills, minions and projectiles
        'Minion', 'Curse', 'Aura', 'Buff', 'Debuff', 'BuffMagnitude', 'BuffEffect', 'SlowMagnitudeModifier', 'Allies',
        'Reviving', 'TemporaryMinion', 'MinionDeath', 'Persistent', 'Trigger', 'Grenade', 'Ammunition', 'Conditional',
        'Repeat', 'Fork', 'Chain', 'Pierce', 'Split', 'Return', 'Slow', 'Shatter', 'Consume', 'NonStackingEffect',
        'DetonationTime', 'FinalStrike', 'BoneSkill', 'Rain', 'Fragment', 'ActiveBlocking', 'Reload',
        // ordinary words
        'Recently', 'Surrounded', 'Immobilised', 'Isolated', 'CloseRange', 'Corpse', 'Sacrifice', 'Recoup', 'LifeLoss',
        'Limit', 'Unaffected', 'Pack', 'MapBoss', 'PowerfulMapBoss', 'ContainsMapBoss', 'AdditionalRareMonster',
        'MonsterModifiers', 'MonsterCategory', 'Biome', 'SekhemaKeys', 'SmallPassive', 'LimitedRespawn', 'Undead',
        'Missions', 'EndgameMissions', 'PlayerHideout', 'ConquerorsBeast', 'ConquerorsTroopRecruitment',
        'ConquerorsRecruitmentOpportunity', 'ConquerorsRecruitmentOutpost', 'ConquerorsAdjacent', 'ConquerorsAligned',
        'ConquerorsInvigorated', 'ConquerorsInspired', 'ConquerorsSiphoned', 'ConquerorsEndurance',
        // how numbers are added up
        'Efficiency', 'Gain', 'StatGain', 'StatConversion', 'Total', 'TotalPlus', 'MaximumTotal', 'EffectiveChance',
        'LeechSameAmount', 'Empowered', 'BetterCurrencyMinimumLevel',
      ],
      // stats whose text marks a word that means another thing there (a flask's charge)
      notIn: { Charges: ['local_%_chance_to_gain_flask_charge_on_kill'] },
      // the Japanese explanation of a word that names another animal than the item lines do: [its text, the right one]
      japanese: { SpiritOfTheStagPossessedPlayer: ['カエル', 'シカ'] },
      // Some item lines write a word without its mark ("毒付与確率が10%増加する"), so these words are also found by their
      // texts (of both languages). The list is the hand check of the trade site's lines of 2026-12; texts with another
      // meaning ("チャージ" is also a flask's) are not in it.
      find: {
        Bleeding: '出血|Bleeding', Poison: '毒|Poison|Poisoned|Poisons', Ignite: '発火|Ignite|Ignited|Ignites',
        Shock: '感電|Shock|Shocked|Shocks', Chill: '冷却|Chill|Chilled|Chills', Freeze: '凍結|凍結蓄積|Freeze|Freezes|Frozen',
        ElementalAilments: '元素系状態異常|Elemental Ailment', DamagingAilments: 'ダメージ性状態異常|Damaging Ailment',
        NonDamagingAilments: '非ダメージ性状態異常|Non-Damaging Ailment',
        ShockedGround: '感電領域|Shocked Ground', ChilledGround: '冷却領域|Chilled Ground', IgnitedGround: '発火領域|Ignited Ground',
        ConsecratedGround: '神聖領域|Consecrated Ground',
        Blind: '盲目|Blind|Blinded', Hinder: '阻害|Hinder|Hindered', Maim: '重傷|Maim|Maimed', Intimidate: '威嚇|Intimidate|Intimidated',
        Withered: '衰弱|Withered', Exposure: '曝露|Exposure', HeavyStun: 'ヘビースタン|Heavy Stun', Enfeeble: 'エンフィーブル|Enfeeble',
        ElementalWeakness: 'エレメンタルウィークネス|Elemental Weakness', TemporalChains: 'テンポラルチェーン|Temporal Chains',
        Onslaught: '猛攻|Onslaught', ArcaneSurge: 'アーケインサージ|Arcane Surge', ChaosSurge: 'カオスサージ|Chaos Surge',
        Lucky: '幸運|Lucky', Unlucky: '不幸|Unlucky', LowLife: '低ライフ|Low Life', LowMana: '低マナ|Low Mana',
        Charges: 'パワーチャージ|フレンジーチャージ|エンデュランスチャージ|Power Charge|Frenzy Charge|Endurance Charge|Endurance charge',
        Rage: '憤怒|Rage', Glory: 'グローリー|Glory', Ward: 'ルーンワード|Runic Ward', Thorns: '棘|Thorns', Leech: 'リーチ|Leech',
        Parry: 'パリィ|Parry', Warcry: 'ウォークライ|Warcry|Warcries', Channelling: 'チャネリング|Channelling',
        Ballista: 'バリスタトーテム|Ballista Totem', RunicInscription: 'ルーンの刻印|Runic Inscription',
        Corrupted: 'コラプト状態|コラプト時|Corrupted|On Corruption', Crafted: 'クラフトモッド|Crafted Modifier', Catalyst: 'カタリスト|Catalysts',
        Waystone: 'ウェイストーン|Waystone|Waystones', RogueExile: 'ローグエグザイル|Rogue Exile', ContainsBreach: 'ブリーチ|Breach|Breaches',
        ContainsAbyss: 'アビス|アビスの亀裂は|アビサルモンスター|Abyss|Abysses|Abyssal Monster|the Abyssal',
        AbyssalDepths: 'アビスの深淵|Abyssal Depths', AbyssalModifiers: 'アビスモッド|Abyssal Modifier',
        ContainsDelirium: 'デリリウムの霧|デリリウムモンスター|Delirium Fog|Delirium Monster',
        ArmourBreak: 'アーマーを破壊|Breaks {0} Armour', EatenSoul: 'ソウルを1個喰らう|Eat a Soul',
        Reservation: 'リザーブ|未リザーブ|Skills reserve|Reserve|Reserves|Reserved|Unreserved|Reservation',
        LineageSupports: 'リネージュサポートジェム|Lineage Support Gem', Hiveblood: 'ハイヴブラッド|Hiveblood',
        Relic: 'レリックに変換|converted to Relics', Boons: '恩恵を得る|Boons',
      },
      boundary: { ja: '', en: "A-Za-z'\\-" }, // letters that may not touch such a text
      // such a text is not looked at in a line like this
      skipIf: {
        ja: { アビス: 'アビスに征服', コラプト状態: 'コラプト状態のヴァールモンスター', 毒: '猛毒|中毒|毒性|毒蛇' },
        en: { 'the Abyssal': 'Conquered by the Abyssal', Corrupted: 'Corrupted Vaal Monster' },
      },
      // Skills and buffs that a line names without a mark ("Trigger Lightning Bolt Skill on Critical Hit"). A buff is
      // looked for when the id of one of the line's stats has its id ("lose_all_fragile_regrowth_when_hit"). not: the ids of
      // those whose name is an ordinary word in the lines, by the hand check of every line of the data of 2026-12.
      named: {
        not: [
          'buff:archon_delay', 'buff:attack_and_cast_speed', 'buff:blood_stance', 'buff:cannot_be_damaged', 'buff:defiance',
          'buff:divinity', 'buff:flask_immune_to_damage', 'buff:fortification', 'buff:fortify', 'buff:frozen', 'buff:ice_bite',
          'buff:plague', 'buff:restore', 'buff:sand_stance', 'buff:sand_triggered', 'buff:soul_eater',
          'buff:support_static_charge', 'skill:apocalypse_fire', 'skill:arc', 'skill:bear_rampage', 'skill:blade_flurry',
          'skill:blink', 'skill:consume_corpse', 'skill:frenzy', 'skill:frost_bolt_nova', 'skill:fulmination', 'skill:leylines',
          'skill:mirage_archer', 'skill:player_melee', 'skill:player_melee_grenade_launcher', 'skill:quick_dodge', 'skill:reap',
          'skill:support_blunt_shockwave', 'skill:tornado',
        ],
        find: { 'skill:unique_animate_weapon': 'ダルヴィーシュの舞|Dancing Dervishes' }, // other ways of writing a name
      },
      // stats that let an item have more modifiers ("Can roll Chronomancy modifiers"): the tag of these modifiers
      modTags: {
        warping_rune_add_item_tag_1: 'chronomancy', warping_rune_add_item_tag_2: 'soul',
        warping_rune_add_item_tag_3: 'berserking', warping_rune_add_item_tag_4: 'marksman',
        warping_rune_add_item_tag_5: 'decay', warping_rune_add_item_tag_6: 'destruction',
      },
      // Words that are written before a line, as patterns (of both languages): "Bonded: +20 to Spirit" (the Japanese page:
      // "絆 スピリット +20"), and in a rune's line the items that it is for ("Martial Weapon, Wand or Staff: 25% reduced Spirit")
      heads: {
        ShamanOnlyMods: '(?:絆|Bonded)\\s*[:：]?', MartialWeapon: '(?:マーシャル武器|Martial Weapon)[^:：]*[:：]',
        CasterWeapon: '(?:キャスター武器|Caster Weapon)[^:：]*[:：]',
      },
      // An explanation of up to this many letters is made of other words ("...は…対象のパワーを5上げる"): they are explained
      // too, when all the texts together have no more letters than moreText
      shortText: { ja: 60, en: 100 },
      moreText: { ja: 480, en: 910 },
    },
    // The POEDB button (always shown on the trade page; opens POEDB / POE2DB in a new tab)
    dbButton: {
      width: 88, // px, the part that opens POEDB
      height: 75,
      dragMargin: 12, // px, the frame around it for moving it with the mouse
      left: 24, // px, first place (below the account links at the top left)
      top: 66, // below "メインサイトに戻る" (bottom at 61 px on the trade page)
      zIndex: 2147482999, // below the effect popup
      frame: 'rgba(40, 30, 20, 0.85)',
      frameBorder: '#6b5530',
      background: '#1e160e',
      border: '#c8a050',
      icon: '#e0b860',
      iconFill: '#3a2a16',
      iconTop: '#5a4220',
      text: '#ffe08a',
    },
    // POEDB site and language part of the address. Pages other than Japanese open in English.
    poedb: {
      poe1: 'https://poedb.tw/',
      poe2: 'https://poe2db.tw/',
      lang: { ja: 'jp', en: 'us' },
    },
    // trade "Item Category" id -> POEDB page. Categories without a page (e.g. "Any Weapon") open the top page.
    poedbPages: {
      poe1: {
        'weapon.bow': 'Bows', 'weapon.claw': 'Claws', 'weapon.dagger': 'Daggers', 'weapon.basedagger': 'Daggers',
        'weapon.runedagger': 'Rune_Daggers', 'weapon.oneaxe': 'One_Hand_Axes', 'weapon.onesword': 'One_Hand_Swords',
        'weapon.basesword': 'One_Hand_Swords', 'weapon.rapier': 'Thrusting_One_Hand_Swords', 'weapon.onemace': 'One_Hand_Maces',
        'weapon.basemace': 'One_Hand_Maces', 'weapon.sceptre': 'Sceptres', 'weapon.staff': 'Staves', 'weapon.basestaff': 'Staves',
        'weapon.warstaff': 'Warstaves', 'weapon.twoaxe': 'Two_Hand_Axes', 'weapon.twomace': 'Two_Hand_Maces',
        'weapon.twosword': 'Two_Hand_Swords', 'weapon.wand': 'Wands', 'weapon.rod': 'Fishing_Rods',
        'armour.chest': 'Body_Armours', 'armour.boots': 'Boots', 'armour.gloves': 'Gloves', 'armour.helmet': 'Helmets',
        'armour.shield': 'Shields', 'armour.quiver': 'Quivers',
        'accessory.amulet': 'Amulets', 'accessory.belt': 'Belts', 'accessory.ring': 'Rings', 'accessory.trinket': 'Trinkets',
        'gem': 'Gem', 'gem.activegem': 'Skill_Gems', 'gem.supportgem': 'Support_Gems', 'gem.supportgemplus': 'Support_Gems',
        'jewel': 'Jewels', 'jewel.base': 'Jewels', 'jewel.abyss': 'Abyss_Jewels', 'jewel.cluster': 'Cluster_Jewel',
        'flask': 'Flasks', 'map': 'Maps', 'map.fragment': 'Map_Fragments', 'map.breachstone': 'Breachstones',
        'map.invitation': 'Misc_Map_Items', 'map.scarab': 'Map_Fragments', 'card': 'Divination_Cards',
        'monster.beast': 'Bestiary', 'monster.yellowbeast': 'Bestiary', 'monster.redbeast': 'Bestiary',
        'heistequipment': 'Heist', 'heistequipment.heistweapon': 'Heist_Gear', 'heistequipment.heisttool': 'Heist_Tools',
        'heistequipment.heistutility': 'Heist_Cloaks', 'heistequipment.heistreward': 'Heist_Brooches',
        'heistmission': 'Heist', 'heistmission.contract': 'Contracts', 'heistmission.blueprint': 'Blueprints',
        'logbook': 'Expedition_Logbooks', 'sanctum.research': 'Sanctum_Research', 'sanctum.relic': 'Relics',
        'tincture': 'Tinctures', 'corpse': 'Corpses', 'graft': 'Graft', 'chart': 'Chart', 'viscera': 'Viscera',
        'currency': 'Currency', 'currency.piece': 'Pieces', 'currency.resonator': 'Resonator', 'currency.fossil': 'Fossil',
        'currency.incubator': 'Incubators', 'currency.heistobjective': 'Heist_Targets', 'currency.omen': 'Omen',
        'currency.tattoo': 'Tattoo',
      },
      poe2: {
        'weapon.claw': 'Claws', 'weapon.dagger': 'Daggers', 'weapon.onesword': 'One_Hand_Swords', 'weapon.oneaxe': 'One_Hand_Axes',
        'weapon.onemace': 'One_Hand_Maces', 'weapon.spear': 'Spears', 'weapon.flail': 'Flails', 'weapon.twosword': 'Two_Hand_Swords',
        'weapon.twoaxe': 'Two_Hand_Axes', 'weapon.twomace': 'Two_Hand_Maces', 'weapon.warstaff': 'Quarterstaves',
        'weapon.talisman': 'Talismans', 'weapon.bow': 'Bows', 'weapon.crossbow': 'Crossbows', 'weapon.wand': 'Wands',
        'weapon.sceptre': 'Sceptres', 'weapon.staff': 'Staves', 'weapon.rod': 'Fishing_Rods',
        'armour.helmet': 'Helmets', 'armour.chest': 'Body_Armours', 'armour.gloves': 'Gloves', 'armour.boots': 'Boots',
        'armour.quiver': 'Quivers', 'armour.shield': 'Shields', 'armour.focus': 'Foci', 'armour.buckler': 'Bucklers',
        'accessory.amulet': 'Amulets', 'accessory.belt': 'Belts', 'accessory.ring': 'Rings',
        'gem': 'Gem', 'gem.activegem': 'Skill_Gems', 'gem.supportgem': 'Support_Gems', 'gem.metagem': 'Meta_Skill_Gem',
        'jewel': 'Jewels', 'flask': 'Flasks', 'flask.life': 'Life_Flasks', 'flask.mana': 'Mana_Flasks', 'flask.charm': 'Charms',
        'map.waystone': 'Waystones', 'map.fragment': 'Map_Fragments', 'map.breachstone': 'Breachstone', 'map.barya': 'Trial_Coins',
        'map.bosskey': 'Pinnacle_Keys', 'map.ultimatum': 'Inscribed_Ultimatum', 'map.tablet': 'Tablet', 'card': 'Divination_Cards',
        'sanctum.relic': 'Relics', 'currency': 'Stackable_Currency', 'currency.omen': 'Omen', 'currency.socketable': 'Augment',
        'currency.rune': 'Runes', 'currency.soulcore': 'Augment', 'currency.idol': 'Augment',
      },
    },
  };

  const REPOE1 = 'https://raw.githubusercontent.com/repoe-fork/repoe-fork.github.io/master/data';
  const REPOE1_SITE = 'https://repoe-fork.github.io'; // the same files as in REPOE1
  const REPOE2 = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data';
  const DAT = 'https://raw.githubusercontent.com/repoe-fork/dat-export/develop'; // the game's tables, as CSV files
  // The item texts of POE2, from the address where go-pob-data publishes its files (the repository on
  // GitHub has the real files in Git LFS: raw.githubusercontent.com only returns a short note about them).
  const GOPOB = 'https://go-pob-data.pages.dev/data/';
  const SOURCES = {
    poe1: {
      files: {
        jaTree: REPOE1 + '/Japanese/passive_skill_trees/Default.json',
        jaStat: REPOE1 + '/Japanese/stat_translations.json',
        jaStatPassive: REPOE1 + '/Japanese/stat_translations/passive_skill.json',
        jaStatAura: REPOE1 + '/Japanese/stat_translations/passive_skill_aura.json',
        jaHandlers: REPOE1 + '/Japanese/stat_value_handlers.json',
        jaCluster: REPOE1 + '/Japanese/cluster_jewel_notables.json',
        enCluster: REPOE1 + '/cluster_jewel_notables.json',
        enStat: REPOE1 + '/stat_translations.json',
        enStatPassive: REPOE1 + '/stat_translations/passive_skill.json',
        enStatAura: REPOE1 + '/stat_translations/passive_skill_aura.json',
        // ggg: filled in from the newest tag of grindinggear/skilltree-export
      },
      // the texts of gems, tinctures and other special items: every other file of the folder. These are many files, so
      // they come from the data's own site (raw.githubusercontent.com refuses too many downloads in a short time).
      moreStats: {
        api: 'https://api.github.com/repos/repoe-fork/repoe-fork.github.io/contents/data/stat_translations',
        en: REPOE1_SITE + '/stat_translations/',
        ja: REPOE1_SITE + '/Japanese/stat_translations/',
        skip: ['atlas_variant.json'], // single words (the choices of the Atlas tree), no item lines
      },
      // The game's tables: the explanations of the words that the item texts mark ("[Phasing|透明化]"), and what the
      // lines of the tree that are in no item text ("Grants Level 20 Barkskin") are made from; the gems as the lines
      // "Supported by Level 10 …" and "+3 to Level of all … Gems" name them. A row has every language.
      tables: {
        terms: { url: DAT + '/current/poe/heuristics/csv/KeywordPopups.csv', columns: ['Id', 'Term', 'Term (Japanese)', 'Definition', 'Definition (Japanese)'] },
        texts: { url: DAT + '/current/poe/heuristics/csv/ClientStrings.csv', columns: ['Id', 'Text', 'Text (Japanese)'] },
        skills: { url: DAT + '/current/poe/heuristics/csv/ActiveSkills.csv', columns: ['DisplayedName', 'DisplayedName (Japanese)', 'Description', 'Description (Japanese)'] },
        supports: { url: DAT + '/current/poe/heuristics/csv/IndexableSupportGems.csv', columns: ['Name', 'Name (Japanese)'] },
        levelSkills: { url: DAT + '/current/poe/heuristics/csv/IndexableSkillGems.csv', columns: ['Name1', 'Name1 (Japanese)'] },
        // the passives that the tree files do not have (see convertPoe1)
        passives: {
          url: DAT + '/current/poe/heuristics/csv/PassiveSkills.csv',
          columns: ['Name', 'Name (Japanese)', 'AscendancyKey', 'Stats', 'Stat1Value', 'Stat2Value', 'Stat3Value', 'Stat4Value', 'Stat5Value'],
        },
        stats: { url: DAT + '/current/poe/heuristics/csv/Stats.csv', columns: ['Id'] },
      },
      tablesVersionUrl: DAT + '/version.txt',
      repoeCommitApi: 'https://api.github.com/repos/repoe-fork/repoe-fork.github.io/commits?path=data&per_page=1',
      gggTagsApi: 'https://api.github.com/repos/grindinggear/skilltree-export/tags?per_page=100',
      // skills granted by items; about 40 MB each. The Japanese page also downloads the English file, but keeps only
      // the English names (they find the skills that the Japanese text names differently from the data).
      gems: { ja: REPOE1 + '/Japanese/gems.json', en: REPOE1 + '/gems.json' },
      // buffs (猛攻, シュライン, ...); both pages use both: the English names, the Japanese texts (the Japanese page),
      // and the Japanese names that the game's explanations of terms begin with ("凍結は、…", see pairLines)
      buffs: { ja: REPOE1 + '/Japanese/buffs.json', en: REPOE1 + '/buffs.json' },
      gggDataUrl: (tag) =>'https://raw.githubusercontent.com/grindinggear/skilltree-export/' + encodeURIComponent(tag) + '/data.json',
    },
    poe2: {
      files: {
        tree: REPOE2 + '/passive_skill_trees/Default.json',
        handlers: REPOE2 + '/stat_value_handlers.json',
      },
      versionUrl: 'https://raw.githubusercontent.com/repoe-fork/poe2/master/version.txt',
      // The texts of the passives and items (use; the first one that has a text wins), then those of other items and of gems
      // (more). They are the parts of one file for each language (texts), on both pages (RePoE's English texts of 1.0 are
      // empty).
      stats: {
        use: ['passive_skill_stat_descriptions', 'stat_descriptions'],
        more: /^(tablet|sanctum_relic|endgame_map|map|utility_flask_buff|gem|skill|active_skill_gem|meta_gem)_stat_descriptions$|^specific_skill_stat_descriptions\//,
      },
      // a MessagePack file compressed with Brotli
      texts: {
        versions: GOPOB + 'meta.json', // the Versions of both games; those of POE2 begin with a number below 3
        manifest: (v) => GOPOB + v + '/manifest.json',
        file: (v, name) => GOPOB + v + '/' + name,
        lang: { ja: 'jp', en: 'en' },
      },
      // the game's tables: the explanations of the words that the item texts mark, and the texts that hold an item line
      tables: {
        terms: { url: DAT + '/current/poe2/heuristics/csv/KeywordPopups.csv', columns: ['Id', 'Term', 'Term (Japanese)', 'Definition', 'Definition (Japanese)'] },
        texts: { url: DAT + '/current/poe2/heuristics/csv/ClientStrings.csv', columns: ['Id', 'Text', 'Text (Japanese)'] },
        skills: { url: DAT + '/current/poe2/heuristics/csv/ActiveSkills.csv', columns: ['Id', 'DisplayedName', 'DisplayedName (Japanese)', 'Description', 'Description (Japanese)'] },
        buffs: { url: DAT + '/current/poe2/heuristics/csv/BuffDefinitions.csv', columns: ['Id', 'Name', 'Name (Japanese)', 'Description', 'Description (Japanese)'] },
      },
      mods: REPOE2 + '/mods.json', // the modifiers of items
      // the Japanese page: the names of the passives
      jaTables: {
        passives: { url: DAT + '/current/poe2/heuristics/csv/PassiveSkills.csv', columns: ['PassiveSkillGraphId', 'Name (Japanese)'] },
      },
      // names that the game puts into a hole of an item line ("Legacy of {0}"), by the hole's handler
      names: {
        passive_keystone_index: { url: DAT + '/current/poe2/heuristics/csv/PassiveKeystoneList.csv', columns: ['DisplayText', 'DisplayText (Japanese)'] },
        mages_legacy_index: { url: DAT + '/current/poe2/heuristics/csv/UniqueMagesLegacy.csv', columns: ['DisplayText', 'DisplayText (Japanese)'] },
      },
      tablesVersionUrl: DAT + '/version2.txt',
    },
  };

  const TEXT = {
    ja: {
      button: '効果データ ★',
      buttonNew: '効果データ ★ 新しいデータがあります',
      buttonFirst: '効果データ ★ 押すとデータを取得します',
      menuUpdate: 'データを更新',
      downloading: (i, n) => `データを取得中… (${i}/${n})`,
      converting: 'データを変換中…',
      done: (n) => `更新しました(パッシブ ${n} 個)`,
      failed: (m) => `更新できませんでした: ${m}`,
      menuHistory: '更新履歴を表示',
      removedTitle: (n) => `今回の更新で表示されなくなった項目(${n} 件)`,
      historyTitle: '更新履歴(表示されなくなった項目)',
      historyEmpty: '表示されなくなった項目は、まだありません。',
      historySave: 'ファイルに保存',
      historyClose: '閉じる',
      historyFile: 'MouseoverDetailViewer_更新履歴.txt',
      historyFileTitle: 'Mouseover Detail Viewer 更新履歴(データの更新で表示されなくなった項目)',
      kinds: { passive: 'パッシブ', skill: 'スキル', buff: 'バフ・用語' },
      pages: { ja: '日本語画面', en: '英語画面' },
      rateLimited: 'GitHub の回数上限に達しました。1時間ほど後に、もう一度押してください。',
      noData: '効果データがありません。画面右下の「効果データ ★」か、Tampermonkey のメニューの「データを更新」を押してください。',
      modsTitle: (line, type) => `${line.replace(/をロールできるようになる$/, '')}(${{ prefix: 'プレフィックス', suffix: 'サフィックス' }[type]})`,
      modLines: '、', // between the lines of one modifier
      modsByItem: '付くモッドは、アイテムの種類によって異なります。',
      noJapanese: '日本語の文がありません(英語の文を表示しています)。',
      noTexts: '日本語データが見つかりませんでした。',
      notFound: 'このパッシブの効果は、データの中に見つかりませんでした。',
      skillTitle: (n, l) => `${n}(レベル ${l})`,
      // a name that the line does not write itself, with its English name ("残忍なシュライン(Brutal Shrine)")
      withEnglish: (n, e) => `${n}(${e})`,
      skillNotFound: 'このスキルの効果は、データの中に見つかりませんでした。',
      dbOpen: 'POEDB を新しいタブで開きます(検索中のアイテムの種類のページ)',
      dbMove: 'ドラッグすると移動します',
      // the line of a support gem on an item: (level) (support's name)
      // ("ソケットされたジェムは…", "装備中の鎧によるスキルは…", "パッシブツリーによって付与されたスキルは…"; on a gem only
      // "レベル1 …によりサポートされる")
      supportLine: /^(?:.+?は\s*)?レベル\s*(\d+)\s*(.+?)\s*(?:によって|により|に)\s*サポートされる$/,
      // the chance that a triggered skill has in its own lines; the item's line has the real one
      triggerChance: /%の確率でこの(?:スペル|スキル|アタック)をトリガーする$/,
      // the row of a skill that an item grants (POE2): (the skill's name)
      grantLine: /^(?:スキルを付与\s*[:：]?\s*)?(?:レベル\s*\d+\s*)?(.+?)$/,
    },
    en: {
      button: 'Detail data ★',
      buttonNew: 'Detail data ★ New data available',
      buttonFirst: 'Detail data ★ Click to download',
      menuUpdate: 'Update data',
      downloading: (i, n) => `Downloading data… (${i}/${n})`,
      converting: 'Converting data…',
      done: (n) => `Updated (${n} passives)`,
      failed: (m) => `Could not update: ${m}`,
      menuHistory: 'Show update history',
      removedTitle: (n) => `No longer shown after this update (${n})`,
      historyTitle: 'Update history (no longer shown)',
      historyEmpty: 'Nothing has stopped being shown yet.',
      historySave: 'Save to file',
      historyClose: 'Close',
      historyFile: 'MouseoverDetailViewer_update_history.txt',
      historyFileTitle: 'Mouseover Detail Viewer update history (what a data update stopped showing)',
      kinds: { passive: 'Passive', skill: 'Skill', buff: 'Buff or term' },
      pages: { ja: 'Japanese page', en: 'English page' },
      rateLimited: 'GitHub request limit reached. Please try again in about an hour.',
      noData: 'No detail data yet. Click "Detail data ★" at the bottom right, or "Update data" in the Tampermonkey menu.',
      modsTitle: (line, type) => `${line.replace(/^Can roll /, '')} (${{ prefix: 'prefixes', suffix: 'suffixes' }[type]})`,
      modLines: ', ',
      modsByItem: 'Some of these modifiers only appear on certain item types.',
      noJapanese: '',
      noTexts: 'The data of the item texts was not found.',
      notFound: 'The effects of this passive were not found in the data.',
      skillTitle: (n, l) => `${n} (Level ${l})`,
      withEnglish: (n) => n,
      skillNotFound: 'The effects of this skill were not found in the data.',
      dbOpen: 'Open POEDB in a new tab (the page of the item category being searched)',
      dbMove: 'Drag to move',
      // ("Socketed Gems are…", "Skills from Equipped Body Armour are…", "Skills granted by your Passive Skill Tree are…";
      // on a gem only "Supported by Level 1 …")
      supportLine: /^(?:.+? (?:are|is) )?Supported by Level (\d+) (.+?)$/i,
      triggerChance: /^[\d.]+% chance to Trigger this (?:Spell|Skill|Attack) /,
      grantLine: /^(?:Grants Skill\s*:?\s*)?(?:Level\s*\d+\s*)?(.+?)$/i,
    },
  };

  // ---------------------------------------------------------------------------
  // Page detection
  // ---------------------------------------------------------------------------
  const TEST = window.__MPV_TEST__ || null; // only set by the local test page
  // The trade site of POE2 is at www.pathofexile.com/trade2 (jp.pathofexile.com/trade2, ...) and also at
  // pathofexile2.com/trade (pathofexile2.com/jp/trade, ...; both were open on 2026-12-13). On pathofexile2.com, the language
  // is the first folder of the address (none: English), and the site changes the address without loading the page again,
  // to its other pages and to another language (see watchPage).
  const NEW_SITE = TEST ? !!TEST.newSite : location.hostname === 'pathofexile2.com';
  const GAME = NEW_SITE ? 'poe2' : (TEST && TEST.game) || (location.pathname.startsWith('/trade2') ? 'poe2' : 'poe1');
  const API = NEW_SITE || GAME === 'poe1' ? '/api/trade' : '/api/trade2'; // the address of the trade site's data
  const KEY_DATA = 'data_' + GAME; // converted table
  const KEY_HISTORY = 'history'; // update history: [{ at, game, lang, items: [[kind, name]] }], newest first
  // The page's language. The trade site in other languages (de., fr., ...; pathofexile2.com/de/trade, ...): only the POEDB
  // button works there (LANG is 'en'), because the detail data is made for Japanese and English.
  let LANG = 'en';
  let OTHER_LANG = false;
  let T = TEXT.en;
  let KEY_CHECK = ''; // { at: time of last check, latest: versions found }, for each game and language
  let onTrade = !NEW_SITE; // a trade page is shown (pathofexile2.com: see watchPage)

  function setLanguage(lang) { // 'ja', 'en', or null (another language)
    LANG = lang || 'en';
    OTHER_LANG = !lang;
    T = TEXT[LANG];
    KEY_CHECK = 'check_' + GAME + '_' + LANG;
  }

  // pathofexile2.com: the trade page of the address, or null (the site's other pages). prefix: the folder of the language
  // ("jp", "de"; "" for English)
  function newSitePage() {
    const m = /^\/(?:([a-z]{2})\/)?trade(?:\/|$)/.exec(location.pathname);
    if (!m) return null;
    return { prefix: m[1] || '', lang: !m[1] ? 'en' : m[1] === 'jp' ? 'ja' : null };
  }

  function startLanguage() {
    if (NEW_SITE) {
      const page = newSitePage();
      return page ? page.lang : null;
    }
    if (TEST) return TEST.lang;
    return location.hostname.startsWith('jp.') ? 'ja' : /^www\./.test(location.hostname) ? 'en' : null;
  }
  setLanguage(startLanguage());

  // The options of a request for the trade site's data. pathofexile2.com answers in the language that the request asks for
  // (its pages ask for the language of their address: "ja-JP", "en-US"; a request that does not ask gets the browser's
  // language), and the browser may keep an answer for some minutes whatever the language: so the request asks for the
  // page's language, and not from the browser's cache.
  function siteRequest() {
    if (!NEW_SITE) return { credentials: 'same-origin' };
    const lang = OTHER_LANG ? document.documentElement.lang || 'en-US' : LANG === 'ja' ? 'ja-JP' : 'en-US';
    return { credentials: 'same-origin', cache: 'no-store', headers: { 'Accept-Language': lang } };
  }
  // The Version of the way the data is made; stored with the data, so data made by an older script is rebuilt.
  // Change it only when the game's conversion changes (a new Version that only changes the page does not ask for a rebuild).
  const DATA_VERSION = { poe1: '1.4.0.2', poe2: '1.4.2.1' }[GAME];

  // ---------------------------------------------------------------------------
  // Download helpers
  // ---------------------------------------------------------------------------
  // type 'arraybuffer': the file's bytes; without a type: its text
  async function httpGet(url, type) {
    for (let n = 1; ; n++) {
      try {
        return await httpGetOnce(url, type);
      } catch (e) {
        if (n >= CONFIG.downloadTries || (e.status && e.status < 500)) throw e; // the same answer would come again
        await new Promise((r) => setTimeout(r, CONFIG.downloadRetryMs));
      }
    }
  }

  function httpGetOnce(url, type) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest(Object.assign({
        method: 'GET',
        url,
        headers: url.includes('api.github.com') ? { Accept: 'application/vnd.github+json' } : {},
        onload: (r) => {
          if (r.status >= 200 && r.status < 300) resolve(type ? r.response : r.responseText);
          else {
            const e = new Error('HTTP ' + r.status + ' ' + url);
            e.status = r.status;
            e.rateLimited = r.status === 429 || (r.status === 403 && url.includes('api.github.com'));
            reject(e);
          }
        },
        onerror: () => reject(new Error('Network error ' + url)),
        ontimeout: () => reject(new Error('Timeout ' + url)),
      }, type ? { responseType: type } : {}));
    });
  }
  const getJson = async (url) => JSON.parse(await httpGet(url));
  const getTable = async ({ url, columns }) => readCsv(await httpGet(url), columns);
  // A file that the data can be made without: other when it does not exist (any more). A download that only failed
  // now stops the update, so that it can be tried again.
  const optional = (promise, other) => promise.catch((e) => { if (e.status === 404 || e.noColumn) return other; throw e; });

  // Runs the jobs (functions that return a promise), several at a time. onDone gets the number of finished jobs.
  async function runJobs(jobs, onDone) {
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < jobs.length) {
        try { await jobs[next++](); } catch (e) { next = jobs.length; throw e; } // no new job after a failed one
        onDone(++done);
      }
    };
    await Promise.all(Array.from({ length: CONFIG.parallelDownloads }, worker));
  }

  // ---------------------------------------------------------------------------
  // File formats of the data: CSV, MessagePack (Brotli: at the end of this script)
  // ---------------------------------------------------------------------------
  // The rows of a CSV table as [{ column: text }], with the given columns. In the texts, a line break is written "\n".
  function readCsv(text, columns) {
    const clean = (x) => (x.includes('\\') ? x.replace(/\\([^])/g, (m, c) => (c === 'n' ? '\n' : c === 'r' ? '' : c === 't' ? ' ' : c)) : x);
    const field = /(?:"([^"]*(?:""[^"]*)*)"|([^,\r\n]*))(,|\r?\n|$)/y;
    if (text.charCodeAt(0) === 0xfeff) field.lastIndex = 1;
    const rows = [];
    let names = null; // the column name of each field
    let row = {};
    for (let i = 0; field.lastIndex < text.length; i++) {
      const m = field.exec(text);
      if (!m) break;
      const value = () => (m[1] != null ? m[1].replace(/""/g, '"') : m[2]);
      if (!names) row[i] = value();
      else if (columns.includes(names[i])) row[names[i]] = clean(value());
      if (m[3] === ',') continue;
      if (names) rows.push(row);
      else {
        names = row;
        const found = Object.values(row);
        const missing = columns.find((c) => !found.includes(c));
        if (missing) throw Object.assign(new Error('No column ' + missing), { noColumn: true });
      }
      row = {};
      i = -1;
    }
    return rows;
  }

  // MessagePack, with the types that the data uses: a map becomes an object, binary data a Uint8Array
  function unpack(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const utf8 = new TextDecoder();
    let at = 0;
    const take = (n) => { at += n; return bytes.subarray(at - n, at); };
    const uint = (n) => { at += n; return n === 1 ? view.getUint8(at - 1) : n === 2 ? view.getUint16(at - 2) : view.getUint32(at - 4); };
    const list = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(read()); return out; };
    const map = (n) => { const out = {}; for (let i = 0; i < n; i++) { const k = read(); out[k] = read(); } return out; };
    function read() {
      const c = uint(1);
      if (c < 0x80) return c;
      if (c < 0x90) return map(c & 15);
      if (c < 0xa0) return list(c & 15);
      if (c < 0xc0) return utf8.decode(take(c & 31));
      if (c >= 0xe0) return c - 256;
      switch (c) {
        case 0xc0: return null;
        case 0xc2: return false;
        case 0xc3: return true;
        case 0xc4: case 0xc5: case 0xc6: return take(uint(1 << (c - 0xc4)));
        case 0xca: at += 4; return view.getFloat32(at - 4);
        case 0xcb: at += 8; return view.getFloat64(at - 8);
        case 0xcc: case 0xcd: case 0xce: return uint(1 << (c - 0xcc));
        case 0xcf: at += 8; return Number(view.getBigUint64(at - 8));
        case 0xd0: at += 1; return view.getInt8(at - 1);
        case 0xd1: at += 2; return view.getInt16(at - 2);
        case 0xd2: at += 4; return view.getInt32(at - 4);
        case 0xd3: at += 8; return Number(view.getBigInt64(at - 8));
        case 0xd9: case 0xda: case 0xdb: return utf8.decode(take(uint(1 << (c - 0xd9))));
        case 0xdc: case 0xdd: return list(uint(2 << (c - 0xdc)));
        case 0xde: case 0xdf: return map(uint(2 << (c - 0xde)));
        default: throw new Error('MessagePack type ' + c);
      }
    }
    return read();
  }

  // The item texts of POE2 in the page's language, in the form of RePoE's stat_translations: { part: list }
  function readTexts(buffer) {
    const unzipped = brotliDecode()(new Int8Array(buffer));
    const parts = unpack(new Uint8Array(unzipped.buffer, unzipped.byteOffset, unzipped.byteLength));
    const variant = ([, text, kind, conditions, handlers]) => {
      const format = [];
      let hole = 0; // "{}" is the next number, "{0}" the first one, "{0:+d}" the first one with its sign
      let string = text.replace(/\\n/g, '\n').replace(/\{(\d*)(?::([^{}]*))?\}/g, (m, n, f) => {
        const i = n === '' ? hole++ : Number(n);
        format[i] = f && f.includes('+') ? '+#' : '#';
        return '{' + i + '}';
      });
      if (kind === 'table_only') string = string.replace(/@/g, ': '); // a name and its value, in two columns in the game
      const index_handlers = format.map(() => []);
      for (const [name, n] of handlers || []) (index_handlers[parseInt(n, 10) - 1] = index_handlers[parseInt(n, 10) - 1] || []).push(name);
      return { string, format, index_handlers, condition: (conditions || []).map(([min, max, negated]) => ({ min, max, negated })) };
    };
    const { use, more } = SOURCES.poe2.stats;
    const lang = LANG === 'ja' ? 'Japanese' : 'English';
    return Object.fromEntries(Object.keys(parts).filter((name) => more.test(name) || use.includes(name))
      .map((name) => [name, unpack(parts[name])[0].map(([, ids, , variants]) => ({ ids, [lang]: variants.map(variant) }))]));
  }

  function compareVersion(a, b) {
    const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number);
    const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d;
    }
    return 0;
  }

  // the versions of everything that the page's data is made from
  async function fetchLatestVersions(game) {
    const S = SOURCES[game];
    const version = async (url) => (await httpGet(url)).trim();
    if (game === 'poe2') {
      const repoe = await version(S.versionUrl);
      return { repoe, tables: await optional(version(S.tablesVersionUrl), ''), texts: await latestTexts(repoe) };
    }
    const commits = await getJson(S.repoeCommitApi);
    const tags = await getJson(S.gggTagsApi);
    const names = tags.map((t) => t.name).filter((n) => /^\d+(\.\d+)*$/.test(n));
    names.sort(compareVersion);
    return { repoe: commits[0] && commits[0].sha, ggg: names[names.length - 1], tables: await optional(version(S.tablesVersionUrl), '') };
  }

  // The address of the item texts of POE2: those of the game's Version (the folder "1.0" for 1.0.0.2.4, so that the texts
  // and the other data are of the same Version), also before go-pob-data's list (meta.json) names it; else the newest
  // listed ones (a folder for each game Version; a new one can be empty at first)
  async function latestTexts(gameVersion) {
    const X = SOURCES.poe2.texts;
    const { versions } = await optional(getJson(X.versions), { versions: [] });
    const own = String(gameVersion || '').split('.').slice(0, 2).join('.');
    const listed = versions.filter((x) => parseInt(x, 10) < 3).sort(compareVersion).reverse();
    const lang = X.lang[LANG];
    for (const v of [...new Set([own, ...listed])].filter(Boolean)) {
      const manifest = await optional(getJson(X.manifest(v)), {});
      const files = Object.values(manifest.translationBundles || {}).find((x) => x && x[lang]);
      if (files) return X.file(v, files[lang]);
    }
    throw new Error(T.noTexts);
  }

  const sameVersions = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

  // ---------------------------------------------------------------------------
  // Stat text builder (stat ids and values -> text), following RePoE's stat_translations format
  // ---------------------------------------------------------------------------
  function stripMarkup(s) {
    // "[Attack]" -> "Attack", "[Glory|Glory consumed]" -> "Glory consumed"
    return s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');
  }

  function buildIndex(lists) {
    // earlier lists win (passive_skill translations override the general ones)
    // The game shows the lines in the order of the translation file, so keep each entry's position.
    const byId = new Map();
    byId.order = new Map();
    let n = 0;
    for (const list of lists) {
      for (const e of list) {
        if (!byId.order.has(e)) byId.order.set(e, n++);
        for (const id of e.ids) if (!byId.has(id)) byId.set(id, e);
      }
    }
    return byId;
  }

  function inRange(v, c) {
    const ok = (c.min == null || v >= c.min) && (c.max == null || v <= c.max);
    return c.negated ? !ok : ok;
  }

  function formatNumber(n, precision, fixed) {
    if (typeof n !== 'number') return String(n);
    if (precision == null) {
      if (Number.isInteger(n)) return String(n);
      return String(Math.round(n * 100) / 100);
    }
    const s = n.toFixed(precision);
    return fixed ? s : String(Number(s));
  }

  function applyHandlers(value, names, handlers) {
    let v = value;
    let precision = null;
    let fixed = null;
    for (const name of names || []) {
      const h = handlers[name];
      if (!h) continue;
      if (h.type === 'int') {
        if (h.multiplier != null) v *= h.multiplier;
        if (h.divisor != null) v /= h.divisor;
        if (h.addend != null) v += h.addend;
        if (h.precision != null) { precision = h.precision; fixed = h.fixed; }
      } else if (h.type === 'relational' && h.values) {
        const s = h.values[String(v)];
        if (s != null) return s;
      }
    }
    return formatNumber(v, precision, fixed);
  }

  function translateStats(stats, index, lang, handlers) {
    // stats: { statId: value } in the order of the passive. Returns { lines, reminders, missing }.
    const used = new Set();
    const blocks = []; // [order, lines]
    const reminders = [];
    let missing = 0;
    for (const id of Object.keys(stats)) {
      if (used.has(id)) continue;
      const e = index.get(id);
      if (!e) { missing++; continue; }
      e.ids.forEach((x) => used.add(x));
      if (e.hidden) continue;
      const variants = e[lang] || [];
      const vals = e.ids.map((x) => (x in stats ? stats[x] : 0));
      const v = variants.find((vr) => vr.condition.every((c, i) => inRange(vals[i], c)));
      if (!v) continue;
      let s = v.string;
      v.format.forEach((f, i) => {
        if (f === 'ignore') return;
        let t = applyHandlers(vals[i], v.index_handlers[i], handlers);
        if (f === '+#' && /^\d/.test(t) && Number(t) > 0) t = '+' + t;
        s = s.split('{' + i + '}').join(t);
      });
      blocks.push([index.order ? index.order.get(e) : blocks.length, stripMarkup(s).split('\n').filter((l) => l.trim())]);
      if (v.reminder_text) reminders.push(stripMarkup(v.reminder_text));
    }
    blocks.sort((a, b) => a[0] - b[0]);
    const lines = [].concat(...blocks.map((b) => b[1]));
    return { lines, reminders, missing };
  }

  // ---------------------------------------------------------------------------
  // English text -> Japanese text (for cluster jewel notables, whose stat ids are not in RePoE)
  // ---------------------------------------------------------------------------
  const NUM = /[+-]?\d+(?:\.\d+)?/g;
  const skeleton = (s) => s.replace(NUM, '#');
  const skeletonOfTemplate = (s) => s.replace(/[+-]?(\{\d+\}|\d+(?:\.\d+)?)/g, '#');
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a line form with {0} holes -> a RegExp for the whole line (the spaces on the trade page can differ). hole: what a
  // hole takes
  const formRx = (t, hole = '(.+?)') => new RegExp('^' + t.split(/\{\d+\}/).map((p) => escapeRe(p).replace(/\s+/g, '\\s*')).join(hole) + '$', 'i');
  const NUMBER_HOLE = '([+-]?[\\d.,]+)';
  // a form made mostly of numbers ("+{0}%") would match other lines; a line without numbers is matched whole
  const mostlyNumbers = (t) => /\{\d+\}/.test(t) && t.replace(/\{\d+\}|[\s+\-%#]/g, '').length < CONFIG.nameScan.formMinFixed;
  // The page uses the first form that a line fits: the exact ones (m, see loadTable), then those with the most words.
  function sortForms(list) {
    const fixed = ({ t }) => t.replace(/\{\d+\}/g, '').length;
    return list.sort((a, b) => (b.m || 0) - (a.m || 0) || fixed(b) - fixed(a));
  }

  // The English text can write a name short in a list ("Power, Frenzy and Endurance Charges", "Malachai's Endurance,
  // Frenzy and Power") or with a small letter ("Power charge"): the text with such names in full. names: a Set,
  // single(name): the name of a plural (see nameFinder)
  const NAME = "[A-Z][\\w'-]*(?: [A-Z][\\w'-]*)*";
  const NAME_LIST = new RegExp(`${NAME}(?:(?:,? (?:and|or) |, )${NAME})+`, 'g');
  function fullNames(text, names, single) {
    const has = (n) => names.has(single(n));
    return text
      .replace(/([A-Z][\w'-]*) ([a-z]+)/g, (t, first, w) => {
        const n = first + ' ' + w[0].toUpperCase() + w.slice(1);
        return names.has(n) ? n : t;
      })
      .replace(NAME_LIST, (list) => {
        const items = new RegExp(NAME, 'g');
        // the names that the list has in full: their last and first words can belong to the others too
        const full = [];
        for (const item of list.match(items)) {
          const w = item.split(' ');
          for (let i = 0; i < w.length; i++) {
            for (let j = i + 2; j <= w.length; j++) if (has(w.slice(i, j).join(' '))) full.push([w[i], w[j - 1]]);
          }
        }
        return !full.length ? list : list.replace(items, (item) => {
          const w = item.split(' ');
          for (const [first, last] of full) {
            if (w.some((x, i) => has(w.slice(i).join(' ') + ' ' + last))) return item + ' ' + last;
            if (w.some((x, i) => has(first + ' ' + w.slice(0, i + 1).join(' ')))) return first + ' ' + item;
          }
          return item;
        });
      });
  }

  // Finds names anywhere in a text, with the rules of CONFIG.nameScan for the language: letters that may not touch
  // a name, words that may not follow it, and lines where a name is not looked at. others: longer names of something
  // else, in which no name is found ("Frenzy" in "Feeding Frenzy"). Returns (text) => [names].
  function nameFinder(names, L, rules, others = []) {
    const S = rules || CONFIG.nameScan;
    const own = new Set(names);
    const all = new Set([...own, ...others]);
    // the English text can write a name of several words in the plural ("Frost Bombs")
    const single = (n) => (L === 'en' && !all.has(n) && / .*s$/.test(n) ? n.slice(0, -1) : n);
    const list = [...all].filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
    if (!list.length) return () => [];
    const b = S.boundary[L] || S.boundary.en;
    const nb = (S.notBefore && S.notBefore[L]) || [];
    const after = nb.length ? `(?!\\s+(?:${nb.map(escapeRe).join('|')})(?![A-Za-z]))` : '';
    const rx = new RegExp(`(?<![${b}])(${list.join('|')})${L === 'en' ? '(s?)' : ''}(?!(?!'s )[${b}])${after}`, 'g'); // "Siphoning Trap's beam"
    const skipIf = (S.skipIf && S.skipIf[L]) || {};
    return (line) => {
      const text = L === 'en' ? fullNames(line, own, single) : line;
      const out = [];
      for (const m of text.matchAll(rx)) {
        const n = m[1];
        if (!own.has(n) || (m[2] && !n.includes(' ')) || out.includes(n) || (skipIf[n] && new RegExp(skipIf[n]).test(text))) continue;
        out.push(n);
      }
      return out;
    };
  }

  // The names that the English item text also writes in lower case ("on death", "restore"): ordinary words there,
  // so they are not looked for as names (CONFIG.nameScan, CONFIG.buffScan). Returns a Set of the names.
  function ordinaryNames(enStat, names) {
    const low = new Map(); // lower case -> the names
    for (const n of names) {
      const l = String(n || '').toLowerCase();
      if (l.length < 3 || l === n) continue;
      if (!low.has(l)) low.set(l, new Set());
      low.get(l).add(n);
    }
    const out = new Set();
    if (!low.size) return out;
    const b = CONFIG.nameScan.boundary.en;
    const rx = new RegExp(`(?<![${b}])(${[...low.keys()].sort((x, y) => y.length - x.length).map(escapeRe).join('|')})(?![${b}])`, 'g');
    for (const e of enStat) {
      for (const v of e.English || []) {
        for (const m of stripMarkup(String(v.string || '')).matchAll(rx)) for (const n of low.get(m[1])) out.add(n);
      }
    }
    return out;
  }

  function buildReverse(enLists, jaIndex) {
    const bySkeleton = new Map();
    for (const list of enLists) {
      for (const e of list) {
        if (e.hidden || !e.English) continue;
        e.English.forEach((v, vi) => {
          const s = stripMarkup(v.string); // the official text has the markup removed too
          const sk = skeletonOfTemplate(s);
          if (!bySkeleton.has(sk)) bySkeleton.set(sk, []);
          bySkeleton.get(sk).push({ e, v, vi, s });
        });
      }
    }
    function compile(c) {
      if (c.re !== undefined) return c.re;
      const order = [];
      let src = '';
      let last = 0;
      const s = c.s;
      const re = /[+-]?\{(\d+)\}/g;
      let m;
      while ((m = re.exec(s))) {
        src += escapeRe(s.slice(last, m.index)) + '([+-]?\\d+(?:\\.\\d+)?)';
        order.push(Number(m[1]));
        last = m.index + m[0].length;
      }
      src += escapeRe(s.slice(last));
      try { c.re = { rx: new RegExp('^' + src + '$'), order }; } catch (_) { c.re = null; }
      return c.re;
    }
    return function toJapanese(text) {
      const list = bySkeleton.get(skeleton(text));
      if (!list) return null;
      for (const c of list) {
        const r = compile(c);
        if (!r) continue;
        const m = r.rx.exec(text);
        if (!m) continue;
        const je = jaIndex.get(c.e.ids[0]);
        if (!je || !je.Japanese || je.ids.join('|') !== c.e.ids.join('|')) continue;
        const jv = je.Japanese[c.vi] || je.Japanese[0];
        const got = {};
        r.order.forEach((idx, k) => { got[idx] = m[k + 1]; });
        let s = jv.string;
        let ok = true;
        jv.format.forEach((f, i) => {
          if (f === 'ignore') return;
          const raw = got[i];
          if (raw == null) { ok = false; return; }
          const neg = raw.startsWith('-');
          const abs = raw.replace(/^[+-]/, '');
          const t = neg ? '-' + abs : (f === '+#' ? '+' + abs : abs);
          s = s.split('{' + i + '}').join(t);
        });
        if (!ok) continue;
        return { text: stripMarkup(s), reminder: jv.reminder_text ? stripMarkup(jv.reminder_text) : null };
      }
      return null;
    };
  }

  // the game's own texts with these ids (the table ClientStrings), in one language
  const gameTexts = (f, ids, L) => f.texts.filter((r) => ids.includes(r.Id))
    .map((r) => stripMarkup(r[L === 'ja' ? 'Text (Japanese)' : 'Text']).trim()).filter(Boolean);

  // The lines of the official tree that are in no item text ("Grants Level 20 Barkskin", "Grants 1 Passive Skill Point"):
  // the game makes them from its own texts (CONFIG.treeTexts) and the skill's name. Returns (English line) => the
  // Japanese line, or null.
  function treeLines(texts, skills) {
    const names = new Map((skills || []).map((r) => [r.DisplayedName.trim(), r['DisplayedName (Japanese)'].trim()]));
    const forms = (texts || []).filter((r) => CONFIG.treeTexts.includes(r.Id)).sort((a, b) => b.Text.length - a.Text.length)
      .map((r) => ({ rx: new RegExp('^' + escapeRe(r.Text).replace(/\\\{\d+\\\}/g, '(.+?)') + '$'), holes: r.Text.match(/\{\d+\}/g) || [], ja: r['Text (Japanese)'] }));
    return (line) => {
      for (const { rx, holes, ja } of forms) {
        const m = rx.exec(line);
        const values = m && m.slice(1).map((x) => (/^\d+$/.test(x) ? x : names.get(x)));
        if (values && ja && values.every(Boolean)) return holes.reduce((t, h, i) => t.split(h).join(values[i]), ja);
      }
      return null;
    };
  }

  function englishLinesToJapanese(enStats, toJapanese) {
    const src = [];
    for (const s of enStats) for (const l of stripMarkup(s).split('\n')) if (l.trim()) src.push(l.trim());
    const lines = [];
    const reminders = [];
    let failed = 0;
    let i = 0;
    while (i < src.length) {
      let done = false;
      // one stat text can be several lines (a keystone can have 6), so try the longest block first
      for (let span = Math.min(CONFIG.maxLinesPerStat, src.length - i); span >= 1; span--) {
        const r = toJapanese(src.slice(i, i + span).join('\n'));
        if (r) {
          for (const l of r.text.split('\n')) if (l.trim()) lines.push(l);
          if (r.reminder) reminders.push(r.reminder);
          i += span;
          done = true;
          break;
        }
      }
      if (!done) { lines.push(src[i]); failed++; i++; }
    }
    return { lines, reminders, failed };
  }

  // ---------------------------------------------------------------------------
  // Line templates ("Allocates {0}", "1 Added Passive Skill is {0}", ...), taken from the data
  // ---------------------------------------------------------------------------
  // Returns [{ t: "Allocates {0}", loose: false }]. A loose form is shared with other mods,
  // so a line in that form shows a popup only when the name is a known passive.
  function passiveTemplates(lists, lang, clusterPairs) {
    const strict = new Set();
    for (const list of lists) {
      for (const e of list) {
        for (const v of e[lang] || []) {
          if (!v.index_handlers.some((h) => h.includes('passive_hash')) || !/\{0\}/.test(v.string)) continue;
          // A text of several lines ("Passive Skills in Radius of {0} can be Allocated\nwithout being connected to
          // your tree\nPassage") may be shown in part, so use each run of lines from the first one that has the name.
          const parts = stripMarkup(v.string).split('\n');
          const at = parts.findIndex((p) => p.includes('{0}'));
          for (let k = at; k < parts.length; k++) strict.add(parts.slice(0, k + 1).join(' '));
        }
      }
    }
    // cluster jewel notable lines name the passive in the text itself ("1 Added Passive Skill is Doom Cast")
    const uses = new Map();
    for (const { text, name } of clusterPairs) {
      if (!text || !name || !text.includes(name)) continue;
      const t = text.split(name).join('{0}');
      uses.set(t, (uses.get(t) || 0) + 1);
    }
    const out = [...strict].map((t) => ({ t, loose: false }));
    for (const [t, n] of uses) {
      if (!strict.has(t)) out.push({ t, loose: n < CONFIG.looseTemplateMaxUses });
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Conversion: downloaded files -> small table { lang: { name: entry } }
  // entry: { n: name, l: effect lines, r: reminder lines, f: 1 if Japanese text is missing }
  // ---------------------------------------------------------------------------
  function addEntry(table, rank, name, entry, r) {
    name = normalize(name || ''); // "太陽の光　ラマコ" has a wide space in the data
    if (!name || !entry.l.length) return;
    const old = rank.get(name);
    if (old != null && old >= r) return;
    rank.set(name, r);
    table[name] = entry;
  }
  // Passives that share a name but not their effects ("オーバーチャージ": Overcharge and Overcharged), by their number,
  // which a line of the trade page has (see lookup). list: [[number, entry]]
  function sharedNames(list) {
    const byName = new Map();
    for (const x of list) {
      const n = normalize(x[1].n);
      if (!byName.has(n)) byName.set(n, []);
      if (x[1].l.length) byName.get(n).push(x);
    }
    const out = {};
    for (const same of byName.values()) {
      if (new Set(same.map(([, e]) => e.l.join('\n'))).size > 1) for (const [number, e] of same) out[number] = e;
    }
    return out;
  }
  // RePoE's reminder_text is a list of [id, text, ...] (or plain texts); add the ones not shown yet
  function mergeReminders(list, extra) {
    const out = list.slice();
    for (const x of extra || []) {
      const s = stripMarkup(String(Array.isArray(x) ? x[1] || '' : x || ''));
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }
  const nodeRank =(isKeystone, isNotable, isAscendancy) => (isKeystone ? 3 : isNotable ? 2 : 1) + (isAscendancy ? 0 : 0.5);
  // The Japanese reminder texts start with the English word ("(Stun Threshold: スタン閾値は…)"); keep only the Japanese
  const unique = (list) => [...new Set(list)];
  const cleanJaReminder = (s) => s.replace(/^\(\s*[A-Za-z][A-Za-z0-9 '\-]*:\s*/, '(');

  // Item lines that name a keystone ("Iron Reflexes", "You have Shepherd of Souls if at least 4 Corrupted Items are
  // Equipped"), taken from the item translations (stat_translations.json; the passive tree file has the effect text
  // for the same ids instead). Returns { ja: { line: entry }, en: { line: entry } }. A keystone that is not on the
  // tree (only on items) has its effect in the game's explanation of the word (terms), or in a reminder text.
  function keystoneLines(enStat, jaStat, gggByName, jaByHash, en, toJapanese, terms) {
    // names: lines that are only a keystone's name; nameMap: English name -> Japanese name of the same line
    const out = { ja: {}, en: {}, names: { ja: [], en: [] }, nameMap: {} };
    const words = { ja: explainedWords(terms, 'ja'), en: explainedWords(terms, 'en') };
    const itemKeystone = (L, line, v) => {
      const m = /^\[([A-Za-z0-9_]+)\|[^\]]*\]$/.exec(String(v.string));
      const word = m && words[L].get(m[1]);
      return word ? { n: line, l: word.e.d, r: [] } : fromReminder(line, v.reminder_text, L === 'ja');
    };
    const jaById = new Map();
    for (const e of jaStat) for (const id of e.ids) if (!jaById.has(id)) jaById.set(id, e);
    const keystoneNames = [...gggByName.values()].filter((n) => n.isKeystone).map((n) => n.name).sort((a, b) => b.length - a.length);
    for (const e of enStat) {
      if (!e.English || !e.ids.some((id) => id.startsWith('keystone_'))) continue;
      const je = jaById.get(e.ids[0]);
      e.English.forEach((v, vi) => {
        const line = normalize(stripMarkup(v.string));
        if (!line || /\{\d+\}/.test(line)) return;
        const name = keystoneNames.find((k) => line === k || line.includes(k));
        const node = name && gggByName.get(name);
        const own = (name && en[name]) || itemKeystone('en', line, v);
        // "Avatar of Fire" is a name; "You have Shepherd of Souls if at least 4 ..." is a sentence
        const isName = line.split(' ').length <= CONFIG.keystoneNameMaxWords;
        if (own.missing && !isName) return; // "Your Energy Shield starts at zero"
        out.en[line] = own;
        if (isName) out.names.en.push(line);
        const jv = je && je.Japanese && je.ids.join('|') === e.ids.join('|') && (je.Japanese[vi] || je.Japanese[0]);
        if (!jv) return;
        const jline = normalize(stripMarkup(jv.string));
        if (!jline || /\{\d+\}/.test(jline)) return;
        if (isName) {
          out.names.ja.push(jline);
          out.nameMap[line] = jline;
        }
        let entry = node && jaByHash.get(node.skill);
        if (!entry && node) {
          // a newer keystone missing from RePoE's Japanese tree: turn the official English text into Japanese
          const r = englishLinesToJapanese(node.stats, toJapanese);
          entry = { n: jline, l: r.lines, r: unique(r.reminders.map(cleanJaReminder)), f: r.failed ? 1 : 0 };
        }
        const ent = entry || itemKeystone('ja', jline, jv);
        if (name && !ent.e && name !== ent.n) ent.e = name; // the English name (see partTitle)
        out.ja[jline] = ent;
      });
    }
    // a name whose effect only the other line has ("Sacrifice of Blood", "You have Sacrifice of Blood if at least 8 …")
    for (const lines of [out.ja, out.en]) {
      for (const n of Object.keys(lines).filter((x) => lines[x].missing)) {
        const other = Object.keys(lines).find((x) => x.includes(n) && !lines[x].missing);
        if (other) lines[n] = Object.assign({}, lines[other], { n });
      }
    }
    return out;
  }
  // A keystone only found on items (Corrupted Soul, Battlemage, ...) is not on the tree, but the item text carries
  // its effect as the reminder text: "(Corrupted Soul: 受けたダメージの…)" -> effect lines
  function fromReminder(name, reminder, japanese) {
    const s = reminder ? stripMarkup(String(reminder)).trim() : '';
    if (!s) return { n: name, l: [], r: [], missing: true };
    const body = (japanese ? cleanJaReminder(s) : s).replace(/^\(/, '').replace(/\)$/, '');
    return { n: name, l: body.split('\n').map((x) => x.trim()).filter(Boolean), r: [] };
  }

  // ---------------------------------------------------------------------------
  // Skills granted by items ("装備するとレベル20冷気のイージスをトリガーする", "Grants Level 20 Bone Armour Skill")
  // ---------------------------------------------------------------------------
  // Line forms come from the item translations: most name the skill with markup "[ColdAegis::{0}|冷気のイージス]",
  // which gives the skill's id; the others are matched by the skill's shown name. {0} is the skill level, if the line does not
  // write the level itself.
  // The support gem's shown name ("投射物回帰サポート", "Returning Projectiles Support")
  const supportName = (g) => stripMarkup(String(g.display_name || (g.base_item && g.base_item.display_name) || '')).trim();
  // the name of a skill or support gem as it is looked for in a line
  const scanName = (g) => stripMarkup(String((g.active_skill && g.active_skill.display_name) || (g.is_support && supportName(g)) || '')).trim();
  // the name of a skill or support gem as its popup shows it (buildSkills)
  const gemTitle = (g) => (g.active_skill ? stripMarkup(String(g.active_skill.display_name || '')) : supportName(g));

  // Skill and support gem names of one language: { byName: active skill name -> id (granted skill lines),
  // supports: support name -> id, scan: name -> id (names found anywhere in a line) }
  // ordinary: the names that the English item text also writes in lower case (ordinaryNames); enOrdinary (the
  // Japanese gems): the gem ids whose English name is one
  function gemNames(gems, lang, ordinary, enOrdinary) {
    const byName = new Map();
    for (const [id, g] of Object.entries(gems)) {
      const n = g && g.active_skill && g.active_skill.display_name;
      if (n && !byName.has(n)) byName.set(n, id);
    }
    // Support gems on items ("ソケットされたジェムはレベル20 投射物回帰サポートによってサポートされる",
    // "Socketed Gems are Supported by Level 20 Returning Projectiles"). Most of these lines are not in the
    // translations, so they are matched by TEXT.supportLine and the support's name. The English line leaves
    // out the word "Support", so the name is stored with and without it.
    const supports = {}; // name -> support gem id
    for (const [id, g] of Object.entries(gems)) {
      if (!g || !g.is_support || !g.support_gem || !g.per_level) continue;
      const n = supportName(g);
      if (!n) continue;
      for (const k of unique([n, n.replace(/\s*(Support|サポート)$/i, '')])) {
        if (!k) continue;
        // the same name can belong to several ids; prefer the one that is a real gem item
        const old = supports[k] && gems[supports[k]];
        if (!old || (!old.base_item && g.base_item)) supports[k] = id;
      }
    }
    // Skill names found anywhere in a line ("Herald of Thunder has 20% increased Mana Reservation Efficiency"):
    // name -> gem id. Names that are also other game words (Blight: the league, Ignite: the ailment) are left out
    // (see CONFIG.nameScan).
    const L = lang === 'Japanese' ? 'ja' : 'en';
    const exclude = new Set(CONFIG.nameScan.exclude[L]);
    const keep = new Set(CONFIG.nameScan.keep[L] || []);
    const scan = {};
    const ordinaryIds = new Set();
    for (const [id, g] of Object.entries(gems)) {
      if (!g) continue;
      const n = scanName(g);
      if (n.length < CONFIG.nameScan.minLength[L] || exclude.has(n)) continue;
      if (!keep.has(n) && (L === 'en' ? ordinary && ordinary.has(n) : enOrdinary && enOrdinary.has(id))) {
        ordinaryIds.add(id);
        continue;
      }
      const old = scan[n] && gems[scan[n]];
      if (!old || (!old.base_item && g.base_item)) scan[n] = id;
    }
    return { byName, supports, scan, ordinaryIds };
  }

  // The item lines that have the name of any skill in one of their holes ("Grants Level {1} {0}", "+{0} to Level of all
  // {1} Gems"): [{ t, name, level }] (the numbers of the holes; level: the level of the skill that the item grants)
  function skillForms(f) {
    const out = gameTexts(f, CONFIG.grantTexts, LANG).map((t) => ({ t, name: 0, level: 1 }));
    for (const e of LANG === 'ja' ? f.jaStat : f.enStat) {
      for (const v of e[LANG === 'ja' ? 'Japanese' : 'English'] || []) {
        const name = (v.index_handlers || []).findIndex((h) => h.includes('display_indexable_skill'));
        if (name >= 0) out.push({ t: stripMarkup(v.string), name });
      }
    }
    return out;
  }

  // Returns { templates: [{ t, id, lv }], skills: { id: { n, d, s: [lines], forms, lv } }, ... } (forms, lv: see levelLines).
  // A template's id can be a list; its lv: the skill's level, if it is not in the line's hole.
  // gn: gemNames() of the same gems. extra (from pairLines): the skills that other items grant, and (the Japanese page)
  // the skills and supports that the English text of the same line names, for the lines whose Japanese name differs from
  // the data. enTitles (the Japanese page): gem id -> English name. rows: the game's table of skills, for those that gems
  // does not have (they have no numbers there).
  function buildSkills(statList, lang, gems, gn, extra, enTitles, rows) {
    const byName = gn.byName;
    const names = [...byName.keys()].sort((a, b) => b.length - a.length);
    const statSkill = extra.statSkill;
    const templates = [];
    const used = new Set();
    const skills = {};
    const clean = (s) => stripMarkup(String(s)).split('\n').map((x) => x.trim()).filter(Boolean);
    const column = (r, name) => String(r[name + (LANG === 'ja' ? ' (Japanese)' : '')] || '').trim();
    const otherSkill = (text) => {
      const found = rows.filter((r) => column(r, 'Description') && column(r, 'DisplayedName') && text.includes(column(r, 'DisplayedName')))
        .sort((a, b) => column(b, 'DisplayedName').length - column(a, 'DisplayedName').length)[0];
      if (!found) return '';
      const id = 'skill:' + found.DisplayedName.trim();
      const n = column(found, 'DisplayedName');
      skills[id] = { n, d: clean(column(found, 'Description')), s: [], lv: {} };
      if (n !== found.DisplayedName.trim()) skills[id].e = found.DisplayedName.trim();
      return id;
    };
    for (const e of statList) {
      for (const v of e[lang] || []) {
        const text = stripMarkup(v.string);
        // the skills that the line marks, at the level that it writes or, if it writes none, the mark's
        // ("{0}%の確率でレベル1[JunTriggeredBloodRage::1|ブラッドレイジ]をトリガーする")
        const marks = [...v.string.matchAll(/\[(\w+)(?:::(\d*)|<)[^|\]]*\|([^\]]*)\]/g)]
          .filter((m) => (gems[m[1]] ? gems[m[1]].active_skill : m[2] != null));
        if (marks.length) {
          const ids = marks.map((m) => (gems[m[1]] ? m[1] : byName.get(m[3]) || otherSkill(m[3])));
          const level = (/(?:level|レベル)\s*(\d+|\{0\})/i.exec(text) || [])[1] || marks[0][2];
          const x = { id: ids.length > 1 ? ids : ids[0], lv: level === '{0}' ? undefined : Number(level) };
          const parts = text.split('\n');
          const at = v.string.split('\n').findIndex((p) => p.includes(marks[0][0]));
          for (let k = at; k < parts.length; k++) templates.push(Object.assign({ t: parts.slice(0, k + 1).join(' ') }, x));
          if (at) templates.push(Object.assign({ t: parts[at] }, x));
          for (const id of ids) if (gems[id]) used.add(id);
          continue;
        }
        if (!/\{0\}/.test(v.string) || !e.ids.some((id) => /grant|trigger|skill/.test(id))) continue;
        const m = /\[([A-Za-z0-9_]+)(?:::|<)[^|\]]*\|[^\]]*\]/.exec(v.string);
        let id = m && gems[m[1]] ? m[1] : null;
        if (!id) {
          // only lines that grant or trigger a skill ("+1 to Level of Socketed Gems" is not one)
          if (!e.ids.some((x) => /grants?_.*skill|skill.*level|trigger|on_gain_skill/.test(x))) continue;
          if (e.ids.some((x) => /gem_level|skill_level_\+|active_skill_level|per_x_player/.test(x))) continue;
          // {0} must be the skill's level ("Trigger Level {0} Ward Shatter", "レベル{0}ワードシャッター"), not a
          // chance or a gem requirement ("requiring Level {0} or lower"); "DNT" texts are unused
          if (!/(Level|レベル)\s*\{0\}/.test(text) || /requiring Level|以下|^DNT/.test(text)) continue;
          const name = names.find((n) => text.includes(n));
          // a Japanese line can name the skill differently from the data: the skill named in the English line
          const paired = statSkill.get(e.ids.join('|'));
          // '' = not in the data; the popup says so
          id = name ? byName.get(name) : (paired && gems[paired] ? paired : otherSkill(text));
        }
        const parts = text.split('\n');
        const at = parts.findIndex((p) => p.includes('{0}'));
        for (let k = at; k < parts.length; k++) templates.push({ t: parts.slice(0, k + 1).join(' '), id });
        if (gems[id]) used.add(id);
      }
    }
    for (const g of extra.grants) if (gems[g.id]) { templates.push(g); used.add(g.id); }
    // support gems (see gemNames), and the support names that the Japanese lines write differently ("クルエルティ")
    const supports = Object.assign({}, gn.supports);
    for (const [n, id] of Object.entries(extra.supportNames)) if (!supports[n] && gems[id]) supports[n] = id;
    // every skill's name, for skillForms: the one that is a gem, where several skills share a name (see gemNames)
    const byShownName = Object.assign(Object.fromEntries(byName), gn.scan);
    for (const [n, id] of Object.entries(extra.skillNames)) if (!byShownName[n] && gems[id]) byShownName[n] = id;
    // the names of the gems as items ("オーバーチャージドシニュー" / the skill "オーバーチャージシニュー")
    for (const [id, g] of Object.entries(gems)) {
      const n = g && g.active_skill && g.base_item && g.base_item.display_name;
      if (n && !byShownName[n]) byShownName[n] = id;
    }
    // skillIds: skills that only the English text of a Japanese line names
    for (const id of [...Object.values(supports), ...Object.values(byShownName), ...extra.skillIds]) if (gems[id]) used.add(id);

    const texts = (o) => [].concat(...Object.values((o && o.stat_text) || {}).map(clean));
    for (const id of used) {
      const g = gems[id];
      // The texts of a skill's levels differ in their numbers only, so each text is kept once (forms), and for each
      // level the text's place in forms and the numbers (see levelLines)
      const forms = [];
      const lv = {};
      for (const [level, p] of Object.entries(g.per_level || {})) {
        const t = texts(p).join('\n');
        if (!t) continue;
        if (!forms.includes(skeleton(t))) forms.push(skeleton(t));
        lv[level] = [forms.indexOf(skeleton(t)), ...(t.match(NUM) || [])].join(' ');
      }
      const a = g.active_skill;
      const desc = a ? a.description : g.support_gem && g.support_gem.support_text;
      skills[id] = {
        n: a ? stripMarkup(a.display_name) : supportName(g),
        d: desc ? clean(desc) : [],
        s: texts(g.static),
        forms,
        lv,
      };
      // the English name, for a line that writes the skill differently (see partTitle)
      const en = enTitles && enTitles.get(id);
      if (en && en !== skills[id].n) skills[id].e = en;
    }
    return { templates, skills, supports, names: gn.scan, byName: byShownName, forms: extra.skillForms };
  }

  // The game's explanations of its terms (the reminder texts of the item lines: "(Fortify: 堅牢化1につき…)"), by the
  // term's English name, in each language: { ja: { term: [lines] }, en: { term: [lines] } }, the text that most lines
  // use, in its parentheses; and lines: { ja: [{ t: line form, k: [terms] }], en: [...] }, the lines whose reminder
  // names the terms. Only the Japanese texts name their terms; the English ones get the names of the Japanese ones of
  // the same stat. A term that is a buff's name shows that buff, with the explanation under the buff's own text (see
  // pairLines). A term without a name of its own ("回収", "直近") is not shown: the popup explains names.
  function termTexts(jaStat, enStat) {
    // the parts of a reminder text, one per term: "(Recently: …)\n(Life Leech: …)", a part can have several lines
    const partsOf = (s) => {
      const out = [];
      for (const line of stripMarkup(String(s || '')).split('\n')) {
        const x = line.trim();
        if (!x) continue;
        if (x.startsWith('(') || !out.length) out.push([x]);
        else out[out.length - 1].push(x);
      }
      return out;
    };
    const nameOf = (part) => { const m = /^\(\s*([A-Za-z][A-Za-z0-9 '\-]*):/.exec(part[0]); return m ? m[1].trim() : ''; };
    const body = (part, japanese) => part.map((x, i) => (i === 0 && japanese ? cleanJaReminder(x) : x).trim()).filter(Boolean);
    const count = { ja: new Map(), en: new Map() };
    const add = (lang, name, lines) => {
      if (!name || !lines.length) return;
      if (!count[lang].has(name)) count[lang].set(name, new Map());
      const c = count[lang].get(name);
      const key = JSON.stringify(lines);
      c.set(key, (c.get(key) || 0) + 1);
    };
    // The lines that a reminder's terms belong to: the whole text, and a line of a longer text where no other stat has
    // the same line ("移動スピードが{0}%減少する" is a line of the Hinder text and also a whole text of its own)
    const linesOf = (s) => stripMarkup(String(s || '')).split('\n').map((x) => normalize(x)).filter(Boolean);
    const owners = { ja: new Map(), en: new Map() }; // line form -> the stats that have it
    for (const [lang, list, key] of [['ja', jaStat, 'Japanese'], ['en', enStat, 'English']]) {
      for (const e of list) {
        const k = e.ids.join('|');
        for (const v of e[key] || []) {
          for (const l of linesOf(v.string)) {
            if (!owners[lang].has(l)) owners[lang].set(l, new Set());
            owners[lang].get(l).add(k);
          }
        }
      }
    }
    const termLines = { ja: new Map(), en: new Map() };
    const addLines = (lang, v, names) => {
      names = names.filter(Boolean);
      if (!names.length) return;
      const ls = linesOf(v.string);
      const forms = ls.length > 1 ? [ls.join(' '), ...ls.filter((l) => owners[lang].get(l).size === 1)] : ls;
      for (const t of forms) {
        if (!termLines[lang].has(t)) termLines[lang].set(t, new Set());
        for (const n of names) termLines[lang].get(t).add(n);
      }
    };
    const jaById = new Map();
    for (const e of jaStat) {
      jaById.set(e.ids.join('|'), e);
      for (const v of e.Japanese || []) {
        const parts = partsOf(v.reminder_text);
        for (const p of parts) add('ja', nameOf(p), body(p, true));
        addLines('ja', v, parts.map(nameOf));
      }
    }
    for (const e of enStat) {
      const je = jaById.get(e.ids.join('|'));
      (e.English || []).forEach((v, vi) => {
        const jv = je && je.Japanese && je.Japanese[vi];
        const names = partsOf(jv && jv.reminder_text).map(nameOf);
        const parts = partsOf(v.reminder_text);
        if (parts.length !== names.length) return;
        parts.forEach((p, i) => add('en', names[i], body(p, false)));
        addLines('en', v, names);
      });
    }
    const most = (m) => Object.fromEntries([...m].map(([name, c]) => [name, JSON.parse([...c].sort((a, b) => b[1] - a[1])[0][0])]));
    const list = (m) => [...m].map(([t, k]) => ({ t, k: [...k] }));
    return { ja: most(count.ja), en: most(count.en), lines: { ja: list(termLines.ja), en: list(termLines.en) } };
  }

  // ---------------------------------------------------------------------------
  // Buffs (猛攻, 堅牢化, シュライン, ...), and the names that the Japanese text writes differently from the data,
  // found through the English text of the same line (the stat ids pair the two languages)
  // ---------------------------------------------------------------------------
  // A buff's popup entry: its name, the data's description, and its effect lines when every version of the buff
  // has the same numbers (a shrine has player, monster and weaker versions). Several buffs can share a name
  // ("出血" is also the stacking bleeding, "神聖領域" also the enemy's ground): the first one with a text is used.
  // null when the data has no text.
  function buffEntry(ids, src, english) {
    const read = (data, id) => {
      const b = data && data[id];
      if (!b) return null;
      const n = String(b.name || '').trim();
      const d = [];
      for (const x of String(b.description || '').split(/\r?\n/)) {
        const t = stripMarkup(x).trim();
        if (/\p{L}/u.test(t) && t !== n && !d.includes(t)) d.push(t); // "@#%*)@#%*@^)" is not a text
      }
      const versions = Object.values(b.templates || {})
        .map((tv) => JSON.stringify((tv.stat_text || []).map((s) => stripMarkup(String(s)).trim()).filter(Boolean)));
      const l = versions.length && versions.every((v) => v === versions[0]) ? JSON.parse(versions[0]) : [];
      return d.length || l.length ? { n, d, l, r: [] } : null;
    };
    for (const id of ids) {
      let e = read(src, id);
      if (!e && src !== english) {
        e = read(english, id); // the Japanese data has no text: the English text, with a note
        if (e) e.f = 1;
      }
      if (!e) continue;
      const en = String((english && english[id] && english[id].name) || '').trim();
      if (!e.n) e.n = en;
      // the Japanese page: the English name, for a line that writes the buff differently (see partTitle)
      if (src !== english && en && en !== e.n) e.e = en;
      return e;
    }
    return null;
  }

  // The words that the item texts mark and the game explains ("[Phasing|透明化]": "透明化を持っている間、…"), by the mark's
  // id: { term: the English word, e: popup entry, marks: the ids that its explanation marks, marked: the texts that the
  // item texts mark (added by the caller, see englishName) }. rows: the game's table KeywordPopups.
  const MARK = /\[([A-Za-z0-9_]+)[^\]|]*(?:\|([^\]]*))?\]/g;
  function explainedWords(rows, L = LANG) {
    const ja = L === 'ja';
    const clean = (s) => stripMarkup(s).replace(/[[\]]/g, ''); // "[Spell|スペル]]は" in the data
    const lines = (s) => (/\bDNT\b/.test(s) ? [] : clean(s).split('\n').map((x) => x.trim()).filter(Boolean)); // "DNT": unused
    const out = new Map();
    for (const r of rows || []) {
      const term = r.Term.trim();
      const own = ja ? lines(r['Definition (Japanese)']) : [];
      const d = own.length ? own : lines(r.Definition);
      if (!term || !d.length) continue;
      const e = { n: (ja && r['Term (Japanese)'].trim()) || term, d, l: [], r: [] };
      if (ja && !own.length) e.f = 1;
      if (e.n !== term) e.e = term;
      const marks = [...r[own.length ? 'Definition (Japanese)' : 'Definition'].matchAll(MARK)].map((m) => m[1]);
      out.set(r.Id, { term, e, marks, marked: new Set() });
    }
    return out;
  }
  // the rows of another table in the form of KeywordPopups
  const asTerms = (rows, kind, name, text) => rows.map((r) => ({
    Id: kind + r.Id, Term: r[name], 'Term (Japanese)': r[name + ' (Japanese)'], Definition: r[text], 'Definition (Japanese)': r[text + ' (Japanese)'],
  }));
  // The English name is for the lines that write the word in other letters ("クラブトーテム" / "カニトーテム", see partTitle),
  // not for those that use it in a sentence ("速くなる"). name: what the marked text of a name looks like
  function englishName({ e, marked }, name) {
    const other = [...marked].filter((x) => !e.n.includes(x) && name.test(x));
    if (e.e && other.length) e.w = other;
    else delete e.e;
  }

  // f: the downloaded files; data: convertPoe1's result; enNames / pageNames: gemNames() of the English gems and
  // of the page's gems. Returns { lines: [{ t, b, s, k, m, n }] (line forms of the page's language; b: buff keys,
  // s: skill ids, k: keystone names, m: 1 for a form that only other items have, n: the numbers of the trade site's lines
  // with this form that do not mean the explained words of b), buffs: { key: entry }, and for
  // buildSkills grants: [{ t: line form, id }], skillForms (see there) and (the Japanese page) statSkill: stat ids ->
  // skill id, supportNames and skillNames: name -> gem id, skillIds: [ids] }.
  function pairLines(f, data, enNames, pageNames, ordinary) {
    const B = CONFIG.buffScan;
    const ja = LANG === 'ja';
    const pageLang = ja ? 'Japanese' : 'English';
    const enBuffs = f.enBuffs || {};
    // the item texts, then those of gems, tinctures and other special items (more); page: in the page's language
    const sets = [{ en: f.enStat, ja: f.jaStat }, ...f.more]
      .map((x, i) => ({ en: x.en, ja: x.ja, page: ja ? x.ja : x.en, terms: termTexts(x.ja, x.en), more: i > 0 }));
    // the rules of CONFIG.buffScan: shown in the game, and an English text that says more than the name
    const stop = new Set(B.textStopWords);
    const stem = (w) => w.slice(0, 5);
    const shown = (id) => {
      const b = enBuffs[id];
      if (!b || b.invisible) return false;
      const own = new Set((String(b.name || '').toLowerCase().match(/[a-z]+/g) || []).map(stem));
      const words = (stripMarkup(String(b.description || '')).toLowerCase().match(/[a-z]+/g) || [])
        .filter((w) => w.length > 2 && !stop.has(w) && !own.has(stem(w)));
      return words.length >= B.minTextWords;
    };
    // buffs by English name (several can share one: "Brutal Shrine"); a skill or keystone name is shown as that
    const notBuff = new Set([...B.exclude, ...Object.keys(enNames.scan), ...((data.keystoneNames && data.keystoneNames.en) || [])]);
    const keep = new Set(B.keep);
    const byName = new Map();
    for (const [id, b] of Object.entries(enBuffs)) {
      const n = String((b && b.name) || '').trim();
      if (n.length < B.minLength || notBuff.has(n)) continue;
      if (!byName.has(n)) byName.set(n, []);
      byName.get(n).push(id);
    }
    for (const [n, ids] of [...byName]) if (!keep.has(n) && (ordinary.has(n) || !ids.some(shown))) byName.delete(n);
    // The game's explanation of the term that a buff is named after ("Fortify": "(堅牢化1につき…)"), which often has the
    // numbers that the buff's own text ("ヒットにより受けるダメージが低下") does not: shown under the buff's own text, as
    // the game shows it in item texts (the buff's own text can say other things: "バナーを設置することで勇猛を消費する").
    // A term and a buff name are the same words, but for an ending of up to 3 letters ("Shock" / "Shocked", "Unnerved" /
    // "Unnerve", "FireExposure" / "Fire Exposure"; not "Chill" / "Chilled Ground", not "FireExposure" / "Fire"); for a
    // term without such a buff (the English words differ: "Freeze" / "Frozen"), its Japanese explanation begins with
    // the buff's Japanese name ("凍結は、…") and the English names begin with the same letter.
    const termsOf = (L) => Object.assign({}, ...sets.map((x) => x.terms[L]).reverse()); // the first text wins
    const terms = termsOf(LANG);
    const jaTerms = termsOf('ja');
    const words = (s) => String(s).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1);
    const letters = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');
    const sameWord = (term, name) => {
      if (letters(term) === letters(name)) return true;
      const tw = words(term), nw = words(name);
      const alike = (a, b) => {
        const [s, l] = a.length <= b.length ? [a, b] : [b, a];
        return s === l || (s.length >= 3 && l.startsWith(s) && l.length - s.length <= 3);
      };
      return tw.length > 0 && tw.length === nw.length && tw.every((w, i) => alike(w, nw[i]));
    };
    const jaBuffData = f.jaBuffs || {};
    const jaName = (id) => String((jaBuffData[id] && jaBuffData[id].name) || '').trim();
    const jaNameBegins = (term, id) => {
      const n = jaName(id);
      const b = String((jaTerms[term] || [''])[0]).replace(/^\(/, '');
      return !!n && b.startsWith(n) && !/^[\p{Script=Han}\p{Script=Katakana}ー]/u.test(b.slice(n.length));
    };
    // the Japanese explanation of the term writes the buff's name (that of "Demonic Power" is not about "Demon's Power")
    const jaWrites = (term, id) => !jaTerms[term] || jaTerms[term].join('').includes(jaName(id));
    // every buff shown in the game, by English name (also those that the words of a line do not find)
    const allByName = new Map();
    for (const [id, b] of Object.entries(enBuffs)) {
      const n = String((b && b.name) || '').trim();
      if (!n || b.invisible) continue;
      if (!allByName.has(n)) allByName.set(n, []);
      allByName.get(n).push(id);
    }
    const notBuffLetters = new Set([...notBuff].map(letters));
    const termBuffs = new Map(); // term -> the names of its buffs
    const buffsOfTerm = (term) => {
      if (!termBuffs.has(term)) {
        const out = [];
        // a keystone or skill named in the reminder ("Avatar of Fire") is shown as that
        if (!notBuffLetters.has(letters(term))) {
          for (const [n, ids] of allByName) {
            if (sameWord(term, n) && (letters(term) === letters(n) || ids.some((id) => jaWrites(term, id)))) out.push(n);
          }
          const tw = words(term);
          if (!out.length && tw.length) {
            for (const [n, ids] of allByName) {
              const nw = words(n);
              if (tw.length === nw.length && tw[0][0] === nw[0][0] && ids.some((id) => jaNameBegins(term, id))) out.push(n);
            }
          }
        }
        termBuffs.set(term, out);
      }
      return termBuffs.get(term);
    };
    // The words that the item texts mark and the game explains. A marked word that is a buff's name ("Blind" / "Blinded")
    // is that buff on every line: the buff's popup has the explanation instead of the buff's own text, which says less
    // or is about another buff of that name ("Physical Thorns"), unless it has the explanation of its reminder.
    const enKeystones = new Set((data.keystoneNames && data.keystoneNames.en) || []);
    const explained = explainedWords(f.terms);
    for (const { page } of sets) {
      for (const e of page) {
        for (const v of e[pageLang] || []) {
          for (const [, id, text] of String(v.string || '').matchAll(MARK)) if (explained.has(id)) explained.get(id).marked.add(text || id);
        }
      }
    }
    const buffWord = new Map(); // buff -> the marked word's id
    for (const [id, word] of explained) {
      const { term, marked } = word;
      // no line marks it, or it is shown as a keystone or skill
      if (!marked.size || enKeystones.has(term) || enNames.scan[term]) { explained.delete(id); continue; }
      englishName(word, /^[\p{Script=Katakana}ー・A-Za-z ]+$/u);
      for (const n of buffsOfTerm(term)) if (byName.has(n) && !buffWord.has(n)) buffWord.set(n, id);
    }
    const buffs = {};
    // term: the term that names the buff in a line's reminder (see the reminder lines below)
    const hasBuff = (key, ids, term) => {
      if (!(key in buffs)) {
        const name = key.split('|')[0];
        const t = terms[term || ''] || terms[Object.keys(terms).find((x) => sameWord(x, name)) || ''];
        let e = buffEntry(ids, ja ? f.jaBuffs : enBuffs, enBuffs);
        // found only through a reminder: the buff's own text is shown only when the rules above show the buff
        if (e && term && !byName.has(name)) { e.d = []; if (!e.l.length) delete e.f; }
        if (!e && t) {
          const jn = ids.map(jaName).find(Boolean);
          e = { n: (ja && jn) || name, d: [], l: [], r: [] };
          if (ja && jn && jn !== name) e.e = name;
        }
        // the explanation says what the buff does; the data's lines have the numbers of one version of it ("Withered"
        // of the Breach monsters: 5%)
        if (e && t) { e.r = t.slice(); e.l = []; if (!e.d.length) delete e.f; }
        // the line's own words chose this buff (see pick), and it only repeats its name ("Ruin" of a gem: "You have Ruin")
        if (e && !t && key !== name && !shown(ids[0]) && !keep.has(name)) e = null;
        if (!t && buffWord.has(name)) e = Object.assign({}, explained.get(buffWord.get(name)).e);
        buffs[key] = e && (e.d.length || e.l.length || e.r.length) ? e : null;
      }
      return !!buffs[key];
    };
    // Several buffs can share a name ("Brutal Shrine": the shrine, and the weaker one of "You have Lesser Brutal
    // Shrine Buff"). The line's own words choose: the buff whose id words ("shrine_lesser_brutal") are all in the
    // English line or in the line's stat ids (stat), the one with the most of them (the first one, when it is as good
    // as any).
    const idWords = (id) => String(id).toLowerCase().split(/[^a-z]+/).filter(Boolean);
    const pick = (key, enLine, stat) => {
      const ids = byName.get(key);
      if (!ids || ids.length < 2) return { key, ids };
      const words = new Set(idWords(enLine + ' ' + stat));
      const score = (id) => { const w = idWords(id); return w.every((x) => words.has(x)) ? w.length : -1; };
      let best = ids[0];
      for (const id of ids) if (score(id) > score(best)) best = id;
      return best === ids[0] ? { key, ids } : { key: key + '|' + best, ids: [best, ...ids.filter((x) => x !== best)] };
    };
    // "Power Charges" is also written "a Power Charge", "Gloom Shrine" also "Gloom Shrines"
    const alias = new Map();
    for (const n of byName.keys()) {
      alias.set(n, n);
      if (/ Charges$/.test(n)) alias.set(n.replace(/s$/, ''), n);
      else if (!/s$/.test(n) && !byName.has(n + 's')) alias.set(n + 's', n);
    }
    for (const [word, n] of Object.entries(B.alias)) if (byName.has(n)) alias.set(word, n);
    const plain = { boundary: CONFIG.nameScan.boundary, skipIf: B.skipIf };
    const findBuffs = nameFinder([...alias.keys()], 'en', plain);
    // families: the buffs named "<family> of <member>" ("Blood Shrine of Rats"), found by "<family> buff(s)" in a line
    const families = new Map(); // family -> member name -> ids
    for (const [id, b] of Object.entries(enBuffs)) {
      const m = /^(.+?) of (.+)$/.exec(String((b && b.name) || '').trim());
      if (!m) continue;
      if (!families.has(m[1])) families.set(m[1], new Map());
      const family = families.get(m[1]);
      if (!family.has(m[0])) family.set(m[0], []);
      family.get(m[0]).push(id);
    }
    const groups = [];
    for (const [word, family] of families) {
      const members = [...family].filter(([, ids]) => ids.some(shown));
      if (members.length > 1) groups.push({ find: nameFinder([word + ' buff', word + ' buffs'], 'en', plain), members });
    }
    // skills and keystones in the English text, found together as the English page finds them ("Lightning Conduit"
    // is the skill, not the keystone "Conduit"); a buff inside one of these names is not a buff
    const findEnNames = nameFinder([...Object.keys(enNames.scan), ...enKeystones], 'en', null, Object.keys(enNames.supports));
    // the Japanese page: those that the Japanese text does not name itself are added through the English text
    const kmap = data.keystoneNameMap || {};
    const findOwn = ja ? nameFinder([...Object.keys(pageNames.scan), ...((data.keystoneNames && data.keystoneNames.ja) || [])],
      'ja', null, Object.keys(pageNames.supports)) : () => [];
    // The forms of the item lines, whole texts and single lines (the text with "#" for its numbers). The texts of other
    // items can have one of them with another meaning (the Cold Exposure of a skill: "{0}% to Cold Resistance"), so
    // such a form is taken from the item texts only.
    const itemForms = new Set();
    for (const list of ja ? [f.jaStatPassive, f.jaStatAura, f.jaStat] : [f.enStatPassive, f.enStatAura, f.enStat]) {
      for (const e of list) {
        for (const v of e[pageLang] || []) {
          const t = stripMarkup(String(v.string || ''));
          for (const x of [t, ...t.split('\n')]) itemForms.add(skeletonOfTemplate(normalize(x)));
        }
      }
    }

    const forms = new Map(); // line form -> { b, s, k, more }
    const texts = new Map(); // line form -> Map: the stat of each text with this line -> what its English names (keys)
    const statSkill = new Map();
    // the gems that the Japanese lines name differently from the gems ("破壊制御" / "制御破壊サポート")
    const supportNames = {};
    for (const r of ja ? f.supports : []) supportNames[normalize(r['Name (Japanese)'])] = enNames.supports[normalize(r.Name)];
    const skillNames = {};
    for (const r of ja ? f.levelSkills : []) skillNames[normalize(r['Name1 (Japanese)'])] = enNames.byName.get(normalize(r.Name1));
    const skillIds = new Set();
    const grants = [];
    // what one English line names: the buffs, and (the Japanese page) the skills and keystones that the Japanese line
    // does not name itself
    const namesIn = (enLine, pageLine, stat) => {
      const found = findEnNames(enLine);
      let masked = enLine;
      for (const n of found) masked = masked.split(n).join(' '.repeat(n.length));
      const b = [];
      for (const n of findBuffs(masked)) {
        const p = pick(alias.get(n), enLine, stat);
        if (!b.includes(p.key) && hasBuff(p.key, p.ids)) b.push(p.key);
      }
      for (const g of groups) {
        if (b.length || !g.find(masked).length) continue;
        for (const [key, ids] of g.members) if (!b.includes(key) && hasBuff(key, ids)) b.push(key);
      }
      if (!ja) return { b, s: [], k: [] };
      const own = findOwn(pageLine);
      const ownIds = new Set(own.map((n) => pageNames.scan[n]).filter(Boolean));
      // a keystone wins over a skill of the same name (as on the page)
      const s = found.filter((n) => !enKeystones.has(n)).map((n) => enNames.scan[n]).filter((id) => id && !ownIds.has(id));
      const k = found.filter((n) => enKeystones.has(n)).map((n) => kmap[n]).filter((n) => n && !own.includes(n));
      return { b, s, k };
    };
    // more: the line is of the texts of other items; stat: the text's stat, when the names are those of its English
    const add = (line, { b, s, k }, more, stat) => {
      const t = normalize(line);
      if (more && itemForms.has(skeletonOfTemplate(t))) return;
      if (mostlyNumbers(t)) return;
      if (stat) {
        if (!texts.has(t)) texts.set(t, new Map());
        texts.get(t).set(stat, new Set([...(texts.get(t).get(stat) || []), ...b, ...s, ...k]));
      }
      if (!b.length && !s.length && !k.length) return;
      const x = forms.get(t) || { b: [], s: [], k: [], more };
      for (const v of b) if (!x.b.includes(v)) x.b.push(v);
      for (const v of s) if (!x.s.includes(v)) x.s.push(v);
      for (const v of k) if (!x.k.includes(v)) x.k.push(v);
      forms.set(t, x);
      for (const id of s) skillIds.add(id);
    };
    // A text of several lines: the whole text as one line (the trade page can show it so), and line by line when both
    // languages have the same number of lines (the names of one line are not put on another line, which other mods can
    // share). A buff goes to the line that writes its name ("猛攻"), as the languages can order the lines differently.
    const addText = (en, page, more, stat) => {
      const enLines = en.split('\n');
      const pageLines = page.split('\n');
      const joined = pageLines.join(' ');
      if (pageLines.length > 1 || enLines.length > 1) add(joined, namesIn(enLines.join(' '), joined, stat), more, stat);
      if (pageLines.length !== enLines.length) return;
      const per = pageLines.map((pl, i) => namesIn(enLines[i], pl, stat));
      for (let i = 0; i < per.length && per.length > 1; i++) {
        per[i].b = per[i].b.filter((bk) => {
          const n = buffs[bk] && buffs[bk].n;
          if (!n || pageLines[i].includes(n)) return true;
          const at = pageLines.findIndex((pl) => pl.includes(n));
          if (at < 0) return true;
          if (!per[at].b.includes(bk)) per[at].b.push(bk);
          return false;
        });
      }
      pageLines.forEach((pl, i) => add(pl, per[i], more, stat));
    };
    const done = new Set();
    for (const { en: enList, ja: jaList, more } of sets) {
      const jaById = new Map();
      if (ja) for (const e of jaList) { const k = e.ids.join('|'); if (!jaById.has(k)) jaById.set(k, e); }
      for (const e of enList) {
        const key = e.ids.join('|');
        const je = jaById.get(key);
        (e.English || []).forEach((v, vi) => {
          const en = stripMarkup(String(v.string || ''));
          const jv = je && je.Japanese && (je.Japanese[vi] || je.Japanese[0]);
          if (!en || (ja && !jv)) return;
          const page = ja ? stripMarkup(String(jv.string || '')) : en;
          if (more) {
            // many texts are in every file of the other items
            if (done.has(en + '\t' + page)) return;
            done.add(en + '\t' + page);
            // a skill with its level (the item texts' ones are found by buildSkills)
            const g = /^Grants Level \{0\} (.+) (?:Skill|Aura)$/.exec(en);
            if (g && enNames.byName.has(g[1])) grants.push({ t: page, id: enNames.byName.get(g[1]) });
          } else if (ja) {
            // the skill of a granted skill line whose Japanese name differs from the data (see buildSkills)
            const whole = namesIn(en.split('\n').join(' '), page.split('\n').join(' '), key);
            if (whole.s.length && !statSkill.has(key)) statSkill.set(key, whole.s[0]);
            for (const id of whole.s) skillIds.add(id);
            // support gems: the markup gives the gem ("[SupportBonespire<gemlevel={0}>|ボーンスパイア]"), or the English
            // line its English name ("クルエルティ" / "Cruelty")
            for (const m of String(jv.string || '').matchAll(/\[(Support[A-Za-z0-9_]+)(?:<[^\]|]*>)?\|([^\]]+)\]/g)) supportNames[m[2].trim()] = m[1];
            const mj = TEXT.ja.supportLine.exec(normalize(page.replace(/\{\d+\}/g, '1')));
            const me = TEXT.en.supportLine.exec(normalize(en.replace(/\{\d+\}/g, '1')));
            const sid = me && enNames.supports[normalize(me[2])];
            if (mj && sid && !supportNames[normalize(mj[2])]) supportNames[normalize(mj[2])] = sid;
          }
          addText(en, page, more, key);
        });
      }
    }
    // Several stats can have the same line, of which only one names something that the line does not write (the one of
    // "Gain {0}% of Physical Damage as Extra Cold Damage if you've used a Sapphire Flask Recently"): such a name belongs
    // to the line only when all of these stats name it.
    for (const [t, x] of forms) {
      const all = (key) => [...texts.get(t).values()].every((names) => names.has(key));
      x.b = x.b.filter((key) => t.includes(buffs[key].n) || all(key));
      x.s = x.s.filter(all);
      x.k = x.k.filter(all);
    }
    // the names that a line already shows ("堅牢化" is both Fortify and Fortification: not shown twice)
    const namesOf = (line) => new Set(((forms.get(normalize(line)) || {}).b || []).map((key) => buffs[key].n));
    // The buffs that the game's reminder of a line names by its term, also where the line's English words name it
    // another way ("Cover Enemies in Ash on Hit": "(Covered in Ash: 灰まみれは…)"). A term of the other items' texts that
    // is no buff ("(Oil Extractor: オイル抽出機は、…)") is shown by the name that its explanation begins with.
    const termEntry = (term) => {
      const m = !notBuffLetters.has(letters(term)) && /^\(?(.+?)(?:とは|には|は)/.exec((jaTerms[term] || [''])[0]);
      return m && terms[term] ? { n: ja ? m[1] : term[0].toUpperCase() + term.slice(1), d: [], l: [], r: terms[term], e: term } : null;
    };
    for (const { terms: { lines: termLines }, more } of sets) {
      for (const { t, k } of termLines[LANG]) {
        const have = namesOf(t);
        const b = [];
        for (const term of k) {
          const found = buffsOfTerm(term).filter((n) => hasBuff(n, allByName.get(n), term));
          if (!found.length && more && !sets[0].terms.ja[term]) {
            const key = 'term:' + term;
            if (!(key in buffs)) buffs[key] = termEntry(term);
            if (buffs[key]) found.push(key);
          }
          for (const key of found) {
            if (have.has(buffs[key].n)) continue;
            have.add(buffs[key].n);
            b.push(key);
          }
        }
        add(t, { b, s: [], k: [] }, more);
      }
    }
    // the words that a line marks: the buff of that word, or the word's own explanation
    const wordBuff = new Map([...buffWord].reverse().map(([n, id]) => [id, n]));
    const marking = new Map(); // line form -> the stats that mark a word on it
    const addWords = (line, ids, more, stat) => {
      const t = normalize(line);
      if (ids.length) marking.set(t, (marking.get(t) || new Set()).add(stat));
      const have = namesOf(line);
      const b = [];
      for (const id of unique(ids)) {
        let key = wordBuff.get(id);
        if (!key || !hasBuff(key, byName.get(key))) {
          key = 'word:' + id;
          buffs[key] = explained.get(id).e;
        }
        if (!have.has(buffs[key].n)) b.push(key);
      }
      add(line, { b, s: [], k: [] }, more);
    };
    for (const { page, more } of sets) {
      for (const e of page) {
        for (const v of e[pageLang] || []) {
          const texts = String(v.string || '').split('\n');
          const ids = texts.map((t) => [...t.matchAll(MARK)].map((m) => m[1]).filter((id) => explained.has(id)));
          if (!ids.some((x) => x.length)) continue;
          const stat = e.ids.join('|');
          texts.forEach((t, i) => addWords(stripMarkup(t), ids[i], more, stat));
          if (texts.length > 1) addWords(stripMarkup(texts.join(' ')), [].concat(...ids), more, stat);
        }
      }
    }
    // The same line can also be of a stat that does not mean the word (the item rarity of a map is not the player's): the
    // numbers of these lines on the trade site
    const numbers = new Map(f.enStat.map((e) => [e.ids.join('|'), (e.trade_stats || []).map((x) => x.id.replace(/^.*stat_/, ''))]));
    const otherNumbers = (t, x) => {
      const word = x.b.some((key) => key.startsWith('word:')) && texts.has(t) && marking.get(t);
      return word ? unique([].concat(...[...texts.get(t).keys()].filter((stat) => !word.has(stat)).map((stat) => numbers.get(stat) || []))) : [];
    };
    const lines = [];
    const used = {};
    for (const [t, x] of forms) {
      const o = { t };
      if (!x.b.length && !x.s.length && !x.k.length) continue;
      if (x.b.length) o.b = x.b;
      if (x.s.length) o.s = x.s;
      if (x.k.length) o.k = x.k;
      if (x.more) o.m = 1;
      const other = otherNumbers(t, x);
      if (other.length) o.n = other;
      for (const key of x.b) used[key] = buffs[key];
      lines.push(o);
    }
    return { lines: sortForms(lines), buffs: used, statSkill, supportNames, skillNames, skillIds: [...skillIds], grants, skillForms: skillForms(f) };
  }

  // Fixed item lines that only look like a passive's line ("1 Added Passive Skill is a Jewel Socket"):
  // the popup does not say "not found" for them
  function notPassiveNames(statList, lang, templates, names) {
    const forms = templates.filter((x) => !x.loose).map((x) => formRx(x.t));
    const known = new Set(Object.keys(names).map((n) => n.toLowerCase()));
    const out = new Set();
    for (const e of statList) {
      for (const v of e[lang] || []) {
        const s = stripMarkup(String(v.string || ''));
        if (/\{\d+\}/.test(s)) continue;
        for (const line of unique([s, ...s.split('\n')])) {
          const t = normalize(line);
          for (const rx of forms) {
            const m = rx.exec(t);
            if (m && !known.has(normalize(m[1]).toLowerCase())) { out.add(t); break; }
          }
        }
      }
    }
    return [...out];
  }

  function convertPoe1(f) {
    const en = {};
    const enRank = new Map();
    const numbered = { ja: [], en: [] }; // [[number, entry]] of the passives that item lines can name
    const gggNodes = Object.values(f.ggg.nodes).filter((n) => n && typeof n === 'object' && n.name && Array.isArray(n.stats) && n.stats.length);
    const gggByName = new Map();
    const gggBySkill = new Map();
    for (const n of gggNodes) {
      gggBySkill.set(n.skill, n);
      const r = nodeRank(n.isKeystone, n.isNotable, !!n.ascendancyName);
      const lines = [];
      for (const s of n.stats) for (const l of stripMarkup(s).split('\n')) if (l.trim()) lines.push(l);
      const entry = { n: n.name, l: lines, r: (n.reminderText || []).map(stripMarkup) };
      if (r < 2) entry.small = 1; // no item line names a small passive (see removedNames)
      else numbered.en.push([n.skill, entry]);
      addEntry(en, enRank, n.name, entry, r);
      const old = gggByName.get(n.name);
      if (!old || nodeRank(old.isKeystone, old.isNotable, !!old.ascendancyName) < r) gggByName.set(n.name, n);
    }

    const ja = {};
    const jaRank = new Map();
    const jaIndex = buildIndex([f.jaStatPassive, f.jaStatAura, f.jaStat]);
    const enLists = [f.enStatPassive, f.enStatAura, f.enStat];
    const itemText = buildReverse(enLists, jaIndex);
    const treeLine = treeLines(f.texts, f.skills);
    const toJapanese = (text) => {
      const r = itemText(text);
      const t = r ? null : treeLine(text);
      return t ? { text: t, reminder: null } : r;
    };
    const jaByHash = new Map();
    for (const p of Object.values(f.jaTree.passives)) {
      if (!p.name || !p.stats) continue;
      // RePoE's tree lacks some lines (granted skills, auras), so first turn the official English text
      // into Japanese; use RePoE's stats when that is not fully possible but RePoE has all the lines.
      const g = gggBySkill.get(p.hash);
      const fromStats = translateStats(p.stats, jaIndex, 'Japanese', f.jaHandlers);
      let entry = { n: p.name, l: fromStats.lines, r: fromStats.reminders };
      if (g) {
        const fromText = englishLinesToJapanese(g.stats, toJapanese);
        if (!fromText.failed || fromStats.lines.length < fromText.lines.length) {
          entry = { n: p.name, l: fromText.lines, r: fromText.reminders, f: fromText.failed ? 1 : 0 };
        }
      }
      entry.r = mergeReminders(entry.r, p.reminder_text);
      const rank = nodeRank(p.is_keystone, p.is_notable, !!p.ascendancy);
      if (rank < 2) entry.small = 1;
      else {
        numbered.ja.push([p.hash, entry]);
        if (g && g.name && g.name !== p.name) entry.e = g.name; // the English name (see partTitle)
      }
      addEntry(ja, jaRank, p.name, entry, rank);
      if (entry.l.length) jaByHash.set(p.hash, entry);
    }

    // The ascendancy passives that only items allocate ("九つの命", by Forbidden Flesh and Forbidden Flame) are in no tree
    // file, but in the game's table of passives, with their stats as places in the table of stats.
    const enIndex = buildIndex(enLists);
    for (const p of f.passives) {
      if (!p.AscendancyKey) continue;
      const stats = {};
      JSON.parse(p.Stats || '[]').forEach((n, i) => { stats[(f.stats[n] || {}).Id] = Number(p[`Stat${i + 1}Value`]); });
      for (const [names, rank, n, index, lang] of [[ja, jaRank, p['Name (Japanese)'], jaIndex, 'Japanese'], [en, enRank, p.Name, enIndex, 'English']]) {
        const t = translateStats(stats, index, lang, f.jaHandlers);
        if (!t.missing) addEntry(names, rank, n, { n, l: t.lines, r: t.reminders }, 0);
      }
    }

    const enNameById = new Map(f.enCluster.map((x) => [x.id, x.name]));
    const enStatById = new Map();
    for (const list of enLists) for (const e of list) for (const id of e.ids) if (!enStatById.has(id)) enStatById.set(id, e);
    const jaClusterPairs = [];
    const enClusterPairs = [];
    let clusterTotal = 0;
    let clusterJapaneseMissing = 0;
    const jaOtherName = []; // notables whose item line names them differently ("ボディーガード" / "ボディガード")
    for (const x of f.jaCluster) {
      clusterTotal++;
      const enName = enNameById.get(x.id);
      const je = jaIndex.get(x.jewel_stat);
      const ee = enStatById.get(x.jewel_stat);
      const jtext = je && je.Japanese && je.Japanese[0] ? stripMarkup(je.Japanese[0].string) : '';
      if (jtext) jaClusterPairs.push({ text: jtext, name: x.name });
      if (ee && ee.English && ee.English[0]) enClusterPairs.push({ text: stripMarkup(ee.English[0].string), name: enName });
      const node = gggByName.get(enName);
      if (!node) continue;
      const r = englishLinesToJapanese(node.stats, toJapanese);
      if (r.failed) clusterJapaneseMissing++;
      const entry = { n: x.name, l: r.lines, r: r.reminders, f: r.failed ? 1 : 0 };
      if (enName && enName !== x.name) entry.e = enName;
      addEntry(ja, jaRank, x.name, entry, 2);
      numbered.ja.push([node.skill, entry]);
      if (jtext && !jtext.includes(x.name)) jaOtherName.push({ text: jtext, entry });
    }
    // take the name from the item line, with the line form that the other notables use
    const clusterForms = unique(jaClusterPairs.filter((p) => p.text.includes(p.name)).map((p) => p.text.split(p.name).join('{0}')));
    for (const { text, entry } of jaOtherName) {
      for (const t of clusterForms) {
        const m = formRx(t).exec(text);
        if (!m) continue;
        const name = normalize(m[1]);
        addEntry(ja, jaRank, name, Object.assign({}, entry, { n: name }), 2);
        break;
      }
    }
    // the game shows each reminder once, even when several lines name the same word ("Arcane Surge")
    const numbers = { ja: sharedNames(numbered.ja), en: sharedNames(numbered.en) };
    for (const entry of new Set([...Object.values(ja), ...Object.values(numbers.ja)])) entry.r = unique(entry.r.map(cleanJaReminder));
    const kl = keystoneLines(f.enStat, f.jaStat, gggByName, jaByHash, en, toJapanese, f.terms);
    const lines = { ja: kl.ja, en: kl.en };
    const keystoneNames = { ja: unique(kl.names.ja), en: unique(kl.names.en) };
    const templates = {
      ja: passiveTemplates([f.jaStatPassive, f.jaStatAura, f.jaStat], 'Japanese', jaClusterPairs),
      en: passiveTemplates(enLists, 'English', enClusterPairs),
    };

    return {
      builtAt: Date.now(),
      templates,
      names: { ja, en },
      numbers,
      lines,
      keystoneNames,
      notNames: { ja: notPassiveNames(f.jaStat, 'Japanese', templates.ja, ja), en: notPassiveNames(f.enStat, 'English', templates.en, en) },
      frames: { ja: gameTexts(f, CONFIG.lineFrames, 'ja'), en: gameTexts(f, CONFIG.lineFrames, 'en') },
      keystoneNameMap: kl.nameMap, // used by pairLines, not kept
      counts: { ja: Object.keys(ja).length, en: Object.keys(en).length, clusterTotal, clusterJapaneseMissing },
    };
  }

  // Texts that differ in their numbers only -> one text with the range of each number: "(15-40)% increased Damage"
  function withRanges(texts) {
    const numbers = texts.map((t) => t.match(NUM) || []);
    let i = -1;
    return texts[texts.length - 1].replace(NUM, (x) => {
      i++;
      const n = numbers.filter((l) => i < l.length).map((l) => Number(l[i]));
      const [a, b] = [Math.min(...n), Math.max(...n)];
      return a === b ? x : `${x.startsWith('+') ? '+\u2060' : ''}(${a}-\u2060${b})`; // \u2060: no line break there
    });
  }

  // POE2: the modifiers with this tag that a line ("Can roll Soul modifiers") means, as popup entries: the prefixes and the
  // suffixes. The tiers of a modifier are one line.
  function taggedMods(f, tag, lang, line) {
    const index = buildIndex([...SOURCES.poe2.stats.use].reverse().map((name) => f.stats[name] || []));
    const between = T.modLines;
    return ['prefix', 'suffix'].map((type) => {
      const groups = new Map(); // the line without its numbers -> the lines with the lowest and highest numbers of each tier
      let byItem = false;
      for (const { generation_type: t, stats, spawn_weights: weights } of Object.values(f.mods)) {
        if (t !== type || !weights.some((w) => w.tag === tag && w.weight)) continue;
        if (weights.some((w) => w.tag !== 'default' && !w.weight)) byItem = true; // not on items of that type
        const [low, high] = ['min', 'max'].map((k) => translateStats(Object.fromEntries(stats.map((x) => [x.id, x[k]])), index, lang, f.handlers)
          .lines.join(between));
        groups.set(skeleton(high), [...(groups.get(skeleton(high)) || []), low, high]);
      }
      return { n: T.modsTitle(line, type), d: [], l: [...groups.values()].map(withRanges), r: byItem ? [T.modsByItem] : [] };
    }).filter((e) => e.l.length);
  }

  // POE2: the skills and buffs that the item texts name without a mark, as words (see explainedWords).
  // Returns (line form, what markedLines knows of it) => [[id, word]].
  function namedWords(f) {
    const W = CONFIG.wordScan.named;
    const { minLength, exclude } = CONFIG.nameScan;
    const words = new Map([...explainedWords(asTerms(f.skills, 'skill:', 'DisplayedName', 'Description')),
      ...explainedWords(asTerms(f.buffs, 'buff:', 'Name', 'Description'))]);
    const not = new Set(W.not.map((id) => words.has(id) && words.get(id).e.n));
    const names = new Map(); // name -> the ids of the skills and buffs with this name
    for (const [id, { e }] of words) {
      for (const n of [e.n, ...(W.find[id] || '').split('|')]) {
        if (n.length >= minLength[LANG] && !exclude[LANG].includes(n) && !not.has(n)) names.set(n, [...(names.get(n) || []), id]);
      }
    }
    const find = nameFinder([...names.keys()], LANG);
    const used = new Set(Object.values(f.mods).flatMap((x) => x.stats.map(({ id }) => id))); // the stats that items have
    return (line, { stats, own, m }) => {
      const ofItems = m || [...stats].some((x) => used.has(x));
      if (!ofItems || T.supportLine.test(line.replace(/\{\d+\}/g, '1'))) return []; // a support can have the name of another skill
      const inStat = (id) => [...stats].some((x) => `_${x}_`.includes(`_${id.split(':')[1]}_`));
      return unique(find(line.replace(/スキル/g, ' ')).map((n) => {
        const ids = names.get(n);
        const skills = ids.filter((id) => id.startsWith('skill:'));
        // of several with this name: the one whose id is in a stat's id, or the first skill
        return skills.some((id) => own.has(id.slice(6))) ? '' : skills.find(inStat) || skills[0] || ids.find(inStat);
      }).filter(Boolean)).map((id) => [id, words.get(id)]);
    };
  }

  // POE2: the item lines with words that the game explains ("[RunefathersChallenge|ルーンファーザーの挑戦]"), in the form of
  // pairLines' result: { lines: [{ t, k, b, m }], buffs: { key: entry } }. keystones: English name in lower case -> the
  // tree's name on the page (such a word is shown as the tree's passive).
  function markedLines(f, lang, keystones) {
    const W = CONFIG.wordScan;
    const words = explainedWords(f.terms);
    for (const [id, [from, to]] of Object.entries(LANG === 'ja' ? W.japanese : {})) {
      const { e } = words.get(id) || { e: { n: '', d: [] } };
      e.n = e.n.replace(from, to);
      e.d = e.d.map((x) => x.split(from).join(to));
    }
    const terms = [...words].map(([id, { e }]) => [e.n, id]);
    const ordinary = new Set(W.exclude.map((id) => words.has(id) && words.get(id).e.n));
    for (const id of W.exclude) words.delete(id);
    // line form -> { ids: its words, texts: the marked texts and their words, stats: the ids of its stats, own: the skills that
    // have this line alone, m: 1 for a form that only other items have }
    const forms = new Map();
    const add = (text, m, stats, own) => {
      const t = normalize(stripMarkup(text));
      if (mostlyNumbers(t)) return;
      // several stats can have the same line, with marks on one of them only
      if (!forms.has(t)) forms.set(t, { ids: new Set(), texts: new Map(), stats: new Set(), own: new Set(), m });
      const form = forms.get(t);
      const { ids, texts } = form;
      for (const x of stats) form.stats.add(x);
      form.own.add(own);
      for (const [, id, as] of text.matchAll(MARK)) {
        texts.set(as || id, id);
        if (!words.has(id) || (W.notIn[id] || []).some((x) => stats.includes(x))) continue;
        words.get(id).marked.add(as || id);
        ids.add(id);
      }
    };
    const { use } = SOURCES.poe2.stats;
    const shownName = LANG === 'ja' ? 'DisplayText (Japanese)' : 'DisplayText';
    [use, Object.keys(f.stats).filter((n) => !use.includes(n))].forEach((names, m) => {
      for (const [e, own] of names.flatMap((n) => (f.stats[n] || []).map((x) => [x, n.split('/')[1]]))) {
        for (const v of e[lang] || []) {
          let texts = [v.string];
          v.index_handlers.forEach((handlers, i) => {
            const list = f.names[handlers.find((h) => f.names[h])];
            if (list) texts = list.map((r) => v.string.split(`{${i}}`).join(r[shownName]));
          });
          for (const s of texts) for (const x of unique([s.replace(/\n/g, ' '), ...s.split('\n')])) add(x, m, e.ids, own);
        }
      }
    });

    // the words without a mark; not those in a longer text that marks another word in an item line ("凍結閾値" is no 凍結)
    const idOf = new Map(Object.entries(W.find).flatMap(([id, texts]) => texts.split('|').map((x) => [x, id])));
    const longer = unique([...terms, ...[...forms.values()].flatMap(({ texts, m }) => (m ? [] : [...texts]))]
      .filter(([x, id]) => !idOf.has(x) && !idOf.has(x.replace(/s$/, '')) && [...idOf].some(([n, i]) => i !== id && x.includes(n)))
      .map(([x]) => x));
    const find = nameFinder([...idOf.keys()], LANG, W, longer);
    const named = namedWords(f);
    const termOf = new Map(terms);
    for (const [t, form] of forms) {
      const { ids, texts, stats } = form;
      for (const n of find(t)) if (words.has(idOf.get(n)) && ![...texts.keys()].some((x) => x.includes(n))) ids.add(idOf.get(n));
      for (const [id, word] of named(t, form)) {
        const { n } = word.e;
        if (ordinary.has(n) || [...ids].map((x) => words.get(x).e.n).some((x) => x.includes(n) || n.includes(x))) continue;
        const key = (id.startsWith('buff:') && termOf.get(n)) || id; // the explanation of a word says more than the buff's text
        if (!words.has(key)) words.set(key, word);
        ids.add(key);
      }
      for (const tag of unique([...stats].map((x) => W.modTags[x]).filter(Boolean))) {
        for (const e of taggedMods(f, tag, lang, t)) {
          words.set('mods:' + e.n, { term: '', e, marks: [], marked: new Set() });
          ids.add('mods:' + e.n);
        }
      }
    }

    // a keystone's line can be its name alone, with or without a mark
    const keystoneIds = new Map([...words].map(([id, { term }]) => [keystones.get(term.toLowerCase()), id]));
    for (const n of keystones.values()) if (keystoneIds.has(n) && !(forms.has(n) && forms.get(n).ids.size)) forms.set(n, { ids: new Set([keystoneIds.get(n)]), m: 0 });
    // the skills that items grant, each in a row of its own ("スキルを付与 レベル4 ボーンブラスト", see grantedSkill): every
    // skill that the game explains
    const skillWords = explainedWords(asTerms(f.skills, 'skill:', 'DisplayedName', 'Description'));
    for (const [id, word] of skillWords) if (!words.has(id)) words.set(id, word);
    for (const word of words.values()) englishName(word, /^[\p{Script=Han}\p{Script=Katakana}ー・のA-Za-z ]+$/u);

    // with the words that a short explanation is made of (see CONFIG.wordScan)
    const size = (ids) => ids.reduce((n, id) => n + words.get(id).e.d.join('').length, 0);
    const withMore = (ids) => {
      const all = unique([...ids, ...ids.flatMap((id) => words.get(id).marks).filter((id) => words.has(id))]);
      return size(ids) <= W.shortText[LANG] && size(all) <= W.moreText[LANG] ? all : ids;
    };
    const buffs = {};
    const lines = [...forms].filter(([, { ids }]) => ids.size).map(([t, { ids, m }]) => {
      const exact = m || [...ids].every((id) => /^(skill|buff):/.test(id)); // not "Grants Level {0} Purity of Ice Skill" for another skill
      const k = [];
      const b = [];
      for (const id of withMore([...ids])) {
        const { term, e } = words.get(id);
        const keystone = keystones.get(term.toLowerCase());
        if (keystone) k.push(keystone);
        else { b.push('word:' + id); buffs['word:' + id] = e; }
      }
      return Object.assign({ t }, k.length && { k }, b.length && { b }, exact && { m: 1 });
    });
    // skill id -> the keys in buffs of its explanation and of the short words in it
    const grants = {};
    for (const id of skillWords.keys()) {
      grants[id.slice('skill:'.length)] = withMore([id]).map((x) => { buffs['word:' + x] = words.get(x).e; return 'word:' + x; });
    }
    for (const id of Object.keys(W.heads)) if (words.has(id)) buffs['word:' + id] = words.get(id).e;
    return { lines: sortForms(lines), buffs, grants };
  }

  // the page's language only: the Japanese texts are in other files than the English ones
  function convertPoe2(f) {
    const lang = LANG === 'ja' ? 'Japanese' : 'English';
    const lists = SOURCES.poe2.stats.use.map((name) => f.stats[name] || []);
    const index = buildIndex(lists);
    const jaNames = new Map((f.passives || []).map((r) => [Number(r.PassiveSkillGraphId), r['Name (Japanese)'].trim()]));
    const names = {};
    const numbered = [];
    const rank = new Map();
    const keystones = new Map(); // see markedLines
    for (const p of Object.values(f.tree.passives)) {
      if (!p.name || !p.stats) continue;
      const n = jaNames.get(p.hash) || p.name;
      const r = translateStats(p.stats, index, lang, f.handlers);
      const k = nodeRank(p.is_keystone, p.is_notable, !!p.ascendancy);
      const entry = { n, l: r.lines, r: mergeReminders(r.reminders, p.reminder_text) };
      if (k < 2) entry.small = 1; // no item line names a small passive (see removedNames)
      else numbered.push([p.hash, entry]);
      if (p.is_keystone) {
        keystones.set(p.name.toLowerCase(), normalize(n));
        if (n !== p.name) entry.e = p.name; // the English name (see partTitle)
      }
      addEntry(names, rank, n, entry, k);
    }
    const marked = markedLines(f, lang, keystones);
    return {
      builtAt: Date.now(),
      templates: { [LANG]: passiveTemplates(lists, lang, []) },
      names: { [LANG]: names },
      numbers: { [LANG]: sharedNames(numbered) },
      pairs: { [LANG]: marked.lines },
      buffs: { [LANG]: marked.buffs },
      grants: { [LANG]: marked.grants },
      frames: { [LANG]: gameTexts(f, CONFIG.lineFrames, LANG) },
      counts: { [LANG]: Object.keys(names).length },
    };
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  let updating = false;
  // The names that the data in use showed on the trade site and the new data cannot show (this page's game and
  // language), for the list after an update and the update history: [[kind, name]]. A part that the old data does
  // not have (made by an older Version) is not compared. Shown: a passive that is not a small one (no item line
  // names a small passive), and a skill or buff that a line really shows with the data in use (see shownBefore; a
  // skill kept in the data for a line that shows something else was never shown). lines(): the item lines. A skill or
  // buff also has its lines (see stillExplained).
  const KIND_ORDER = { passive: 0, skill: 1, buff: 2 };
  function removedNames(old, data, lines) {
    if (!old) return [];
    // all: the new data (every name it has, so a name that it still has is not listed)
    const parts = (d, all) => {
      const out = {};
      const add = (kind, part, names) => { if (part || all) out[kind] = new Set(part ? names().map(normalize) : []); };
      const pn = d.names && d.names[LANG];
      add('passive', pn, () => Object.keys(pn).filter((n) => all || !(pn[n] && pn[n].small)));
      const sk = d.skills && d.skills[LANG];
      add('skill', sk, () => Object.values(sk.skills || {}).map((s) => s && s.n).filter(Boolean));
      const bf = d.buffs && d.buffs[LANG];
      add('buff', bf, () => Object.values(bf).map((b) => b && b.n).filter(Boolean));
      return out;
    };
    const before = parts(old, false);
    const now = parts(data, true);
    let out = [];
    for (const [kind, names] of Object.entries(before)) for (const n of names) if (!now[kind].has(n)) out.push([kind, n]);
    const check = out.filter(([kind]) => kind !== 'passive');
    if (check.length) {
      const seen = shownBefore(check, old, lines);
      out = out.filter(([kind, n]) => kind === 'passive' || seen.has(kind + '\t' + n))
        .map(([kind, n]) => [kind, n, seen.get(kind + '\t' + n) || []]);
    }
    return out.sort((a, b) => KIND_ORDER[a[0]] - KIND_ORDER[b[0]] || a[1].localeCompare(b[1], LANG));
  }

  // Which of these skills and buffs ([[kind, name]]) the data in use (old, the one loadTable loaded) shows on a line:
  // a support gem is shown by its "Supported by" line; the others are looked up as the popup does, on the item lines
  // that write the names and on the line forms that name them through the English text or grant the skill.
  // Returns a Map: "kind\tname" -> [[line, number of explained words in it]].
  function shownBefore(items, old, lines) {
    const want = new Set(items.map(([kind, n]) => kind + '\t' + n));
    const seen = new Map();
    const sk = (old.skills && old.skills[LANG]) || {};
    const skills = sk.skills || {};
    const ids = new Set(Object.keys(skills).filter((id) => skills[id] && want.has('skill\t' + skills[id].n)));
    for (const id of Object.values(sk.supports || {})) if (ids.has(id)) seen.set('skill\t' + skills[id].n, []);
    const bf = (old.buffs && old.buffs[LANG]) || {};
    const keys = new Set(Object.keys(bf).filter((k) => bf[k] && want.has('buff\t' + bf[k].n)));
    const test = new Set();
    for (const p of (old.pairs && old.pairs[LANG]) || []) {
      if ((p.s || []).some((id) => ids.has(id)) || (p.b || []).some((k) => keys.has(k))) test.add(p.t.replace(/\{\d+\}/g, '1'));
    }
    for (const x of sk.templates || []) if ([].concat(x.id).some((id) => ids.has(id))) test.add(x.t.replace(/\{\d+\}/g, '1'));
    const names = items.map(([, n]) => n);
    for (const l of lines()) if (names.some((n) => l.includes(n))) test.add(l);
    for (const l of test) {
      const parts = explainedParts(l);
      for (const part of parts) {
        const key = (SOURCE.get(part) || []).join('\t');
        if (want.has(key)) seen.set(key, [...(seen.get(key) || []), [l, parts.length]]);
      }
    }
    return seen;
  }

  // the words that the popup of a line explains
  function explainedParts(line) {
    const r = lookup(line);
    return !r || r.missing ? [] : r.multi || [r];
  }

  // With the new data: do the lines of a removed name still explain as many words? (The name is another one now:
  // "串刺し効果", "串刺し".)
  const stillExplained = ([, , lines]) => !!lines && lines.length > 0 && lines.every(([l, n]) => explainedParts(l).length >= n);

  // The item lines of the game data as the trade site shows them (a number in each hole), whole and line by line
  function itemLines(statList, lang) {
    const out = new Set();
    for (const e of statList || []) {
      for (const v of e[lang] || []) {
        const s = stripMarkup(String(v.string || '')).replace(/\{\d+(?::[^}]*)?\}/g, '1');
        if (s.includes('\n')) out.add(normalize(s));
        for (const x of s.split('\n')) { const t = normalize(x); if (t) out.add(t); }
      }
    }
    return [...out];
  }

  function addHistory(items) {
    const list = GM_getValue(KEY_HISTORY, []);
    list.unshift({ at: Date.now(), game: GAME, lang: LANG, items });
    GM_setValue(KEY_HISTORY, list.slice(0, CONFIG.historyMax));
  }

  // The downloads of everything that the page's data is made from, but the gems: functions that put the files into got
  async function fileJobs(versions, got) {
    const S = SOURCES[GAME];
    const jobs = [];
    const add = (key, load) => jobs.push(async () => { got[key] = await load(); });
    const addJson = (files) => { for (const [key, url] of Object.entries(files)) add(key, () => getJson(url)); };
    addJson(S.files);
    for (const [key, t] of Object.entries(S.tables)) add(key, () => optional(getTable(t), []));
    if (GAME === 'poe2') {
      add('mods', () => optional(getJson(S.mods), {}));
      got.names = {};
      for (const [key, t] of Object.entries(S.names)) jobs.push(async () => { got.names[key] = await optional(getTable(t), []); });
      got.stats = {};
      if (versions.texts) jobs.push(async () => { Object.assign(got.stats, readTexts(await httpGet(versions.texts, 'arraybuffer'))); });
      if (LANG === 'ja') add('passives', () => getTable(S.jaTables.passives));
      return jobs;
    }
    addJson({ ggg: S.gggDataUrl(versions.ggg), enBuffs: S.buffs.en, jaBuffs: S.buffs.ja });
    got.more = [];
    const inUse = (name) => Object.values(S.files).some((url) => url.endsWith('/stat_translations/' + name));
    for (const { name } of await optional(getJson(S.moreStats.api), [])) {
      if (!/\.json$/.test(name) || inUse(name) || S.moreStats.skip.includes(name)) continue;
      const texts = { en: [], ja: [] };
      got.more.push(texts);
      for (const L of ['en', 'ja']) jobs.push(async () => { texts[L] = await optional(getJson(S.moreStats[L] + name), []); });
    }
    return jobs;
  }

  async function updateData() {
    if (updating) return;
    updating = true;
    try {
      showButton(T.downloading(0, 1), true);
      const versions = await fetchLatestVersions(GAME);
      const got = {};
      const jobs = await fileJobs(versions, got);
      // the skills: the English file (the Japanese page keeps only its names), then the page's file
      const gemFiles = GAME === 'poe1' ? (LANG === 'ja' ? ['en', 'ja'] : ['en']) : [];
      const total = jobs.length + gemFiles.length;
      const progress = (done) => showButton(T.downloading(Math.min(done + 1, total), total), true);
      progress(0);
      await runJobs(jobs, progress);
      let gems = null;
      let enNames = null;
      let enTitles = null;
      let ordinary = new Set();
      for (let i = 0; i < gemFiles.length; i++) {
        progress(jobs.length + i);
        gems = null; // about 40 MB each: let the English file go before the Japanese one comes
        gems = await getJson(SOURCES.poe1.gems[gemFiles[i]]);
        if (gemFiles[i] === 'en') {
          // the skill and buff names that the English item text also writes in lower case
          const names = [...Object.values(gems).filter(Boolean).map(scanName),
            ...Object.values(got.enBuffs || {}).map((b) => String((b && b.name) || '').trim())];
          ordinary = ordinaryNames(got.enStat, names);
          enNames = gemNames(gems, 'English', ordinary);
          // the English names of the skills, for the Japanese page's popups (see partTitle)
          if (LANG === 'ja') enTitles = new Map(Object.entries(gems).filter(([, g]) => g).map(([id, g]) => [id, gemTitle(g)]));
        }
      }
      showButton(T.converting, true);
      await new Promise((r) => setTimeout(r, 30));
      const data = GAME === 'poe1' ? convertPoe1(got) : convertPoe2(got);
      const lang = LANG === 'ja' ? 'Japanese' : 'English';
      const statList = LANG === 'ja' ? got.jaStat : got.enStat;
      if (gems) {
        const pageNames = LANG === 'ja' ? gemNames(gems, lang, ordinary, enNames.ordinaryIds) : enNames;
        const pairs = pairLines(got, data, enNames, pageNames, ordinary);
        data.skills = { [LANG]: buildSkills(statList, lang, gems, pageNames, pairs, enTitles, got.skills) };
        data.pairs = { [LANG]: pairs.lines };
        data.buffs = { [LANG]: pairs.buffs };
        gems = null;
      }
      delete data.keystoneNameMap;
      data.made = { [LANG]: versions };
      data.scriptVersion = DATA_VERSION;
      // Each part is { ja, en }. What the other language's page made (with this Version) is kept until that page updates.
      const old = GM_getValue(KEY_DATA, null);
      if (old && old.scriptVersion === DATA_VERSION) {
        for (const [k, v] of Object.entries(old)) if (v && typeof v === 'object') data[k] = Object.assign({}, v, data[k]);
      }
      const before = removedNames(old, data, () => itemLines(statList, lang));
      GM_setValue(KEY_DATA, data);
      GM_setValue(KEY_CHECK, { at: Date.now(), latest: versions });
      loadTable();
      const removed = before.filter((x) => !stillExplained(x)).map(([kind, n]) => [kind, n]);
      showButton(T.done(data.counts[LANG]), true);
      setTimeout(hideButton, CONFIG.doneMessageMs);
      if (removed.length) {
        addHistory(removed);
        showList(T.removedTitle(removed.length), [{ items: removed }]);
      }
    } catch (e) {
      console.error('[Mouseover Detail Viewer]', e);
      showButton(e.rateLimited ? T.rateLimited : T.failed(e.message), false);
    } finally {
      updating = false;
    }
  }

  // Shows the button, blinking, when the stored data is missing or old; returns whether it is
  function askForUpdate() {
    const data = GM_getValue(KEY_DATA, null);
    const check = GM_getValue(KEY_CHECK, null);
    let label = '';
    if (!data) label = T.buttonFirst;
    else if (data.scriptVersion !== DATA_VERSION) label = T.buttonNew; // made by an older way of making it
    else if (!data.made[LANG]) label = T.buttonFirst; // the data is made for one language at a time
    else if (check && check.latest && !sameVersions(check.latest, data.made[LANG])) label = T.buttonNew;
    if (label) showButton(label, false, true);
    return !!label;
  }

  async function dailyCheck() {
    if (askForUpdate()) return;
    const check = GM_getValue(KEY_CHECK, null);
    if (check && Date.now() - check.at <= CONFIG.checkIntervalHours * 3600 * 1000) return;
    let latest = check && check.latest;
    try {
      latest = await fetchLatestVersions(GAME);
    } catch (e) {
      // it is tried again next time; the time is recorded, so a rate limit does not cause repeated calls
    }
    GM_setValue(KEY_CHECK, { at: Date.now(), latest });
    if (!updating) askForUpdate();
  }

  // Back in this tab while its button blinks: when another tab has updated the data, this tab uses it too
  function useOtherTabsData() {
    if (document.hidden || updating || !button || !button.classList.contains('mpv-blink') || askForUpdate()) return;
    loadTable();
    hideButton();
  }

  // ---------------------------------------------------------------------------
  // Lookup
  // ---------------------------------------------------------------------------
  let table = null; // { name: entry } for this page's language
  let numberTable = {}; // a passive's number -> entry, for passives that share a name (see sharedNames)
  let matchers = []; // [{ rx }]
  let lineTable = {}; // whole line text -> entry (keystone lines)
  let skillTable = {}; // skill id -> skill (skills granted by items)
  let supportTable = {}; // support gem name -> skill id (support gems on items)
  let frames = []; // [rx] lines that hold another line ("ユニークの敵が付近にいる場合、…")
  let heads = []; // [{ rx, key }] POE2: the words before a line (see CONFIG.wordScan) and their keys in buffTable
  let skillNames = {}; // skill name -> skill id, and
  let skillLines = []; // [rx] the lines that have a skill's name in a hole (see skillForms)
  let findNames = () => []; // finds keystone and skill names anywhere in a line
  let nameKinds = {}; // name -> { k: keystone entry } | { s: skill id }
  // [{ rx, b, s, k, n }] lines whose English text names a buff, or (Japanese page) a skill or keystone that the
  // Japanese text names differently from the data
  let pairMatchers = [];
  let buffTable = {}; // buff key -> entry
  // POE2: skill id -> the keys of its explanation in buffTable (the skills that items grant); null: data made before 1.4.2
  let grantTable = null;
  let grantNames = new Map(); // POE2: the shown name of a skill in grantTable -> its id
  let notNames = new Set(); // fixed lines that only look like a passive's line
  const cache = new Map(); // the row's data-field and the line text -> entry | null
  const SOURCE = new WeakMap(); // popup entry -> [kind, name] of the skill or buff that it shows (see shownBefore)

  function loadTable() {
    cache.clear();
    if (typeof hidePopup === 'function' && popup) hidePopup(); // the shown text may be from before the update
    const data = GM_getValue(KEY_DATA, null);
    findNames = () => []; nameKinds = {}; pairMatchers = []; buffTable = {}; notNames = new Set(); grantTable = null; grantNames = new Map();
    table = (data && data.names[LANG]) || null;
    if (table && !Object.keys(table).length) table = null; // the Japanese page of POE2 had no data before 1.4.0
    numberTable = (data && data.numbers && data.numbers[LANG]) || {};
    if (!table) { lineTable = {}; skillTable = {}; supportTable = {}; matchers = []; frames = []; heads = []; skillLines = []; return; }
    lineTable = (data.lines && data.lines[LANG]) || {};
    const sk = (data.skills && data.skills[LANG]) || { templates: [], skills: {} };
    skillTable = sk.skills;
    supportTable = sk.supports || {};
    frames = ((data.frames && data.frames[LANG]) || []).map((t) => formRx(t));
    skillNames = sk.byName || {};
    skillLines = (sk.forms || []).map(({ t, name, level }) => new RegExp('^' + escapeRe(t).replace(/\s+/g, '\\s*')
      .replace(/\\\{(\d+)\\\}/g, (m, i) => (Number(i) === name ? '(?<name>.+?)' : Number(i) === level ? '(?<level>\\d+)' : NUMBER_HOLE)) + '$', 'i'));

    // names found anywhere in a line: keystones first (a skill can have the same name), longer names first
    for (const [n, id] of Object.entries(sk.names || {})) nameKinds[n] = { s: id };
    for (const n of (data.keystoneNames && data.keystoneNames[LANG]) || []) {
      const e = lineTable[n] || table[n];
      if (e && !e.missing) nameKinds[n] = { k: e };
    }
    findNames = nameFinder(Object.keys(nameKinds), LANG, null, Object.keys(supportTable));
    // m: a form that only other items have; it is matched with numbers only, so that it fits no item line
    pairMatchers = ((data.pairs && data.pairs[LANG]) || []).map(({ t, b, s, k, m, n }) => ({ rx: m ? formRx(t, NUMBER_HOLE) : formRx(t), b, s, k, n }));
    buffTable = (data.buffs && data.buffs[LANG]) || {};
    for (const b of Object.values(buffTable)) if (b && typeof b === 'object') SOURCE.set(b, ['buff', b.n]);
    grantTable = (data.grants && data.grants[LANG]) || null;
    for (const [id, keys] of Object.entries(grantTable || {})) {
      const e = buffTable[keys[0]];
      if (e && !grantNames.has(normalize(e.n))) grantNames.set(normalize(e.n), id);
    }
    notNames = new Set((data.notNames && data.notNames[LANG]) || []);
    heads = Object.entries(GAME === 'poe2' ? CONFIG.wordScan.heads : {}).map(([id, t]) => ({ rx: new RegExp(`^${t}\\s*`), key: 'word:' + id }))
      .filter(({ key }) => buffTable[key]);
    // strict forms first, and longer forms first ("Allocates {0} if you have ... Forbidden Flesh" before "Allocates {0}")
    const list = (data.templates[LANG] || []).map((x) => ({ t: x.t, loose: x.loose, skill: null }))
      .concat(sk.templates.map((x) => ({ t: x.t, loose: false, skill: x.id, lv: x.lv })))
      .sort((a, b) => Number(a.loose) - Number(b.loose) || b.t.length - a.t.length);
    // a skill line has numbers in its holes: the skill's level, or (lv) others
    matchers = list.map(({ t, loose, skill, lv }) => ({ rx: skill != null ? formRx(t, NUMBER_HOLE) : formRx(t), loose, skill, lv }));
  }

  // a skill's lines at a level of its data (data made by an older Version has the lines themselves)
  function levelLines({ forms, lv }, level) {
    if (!forms) return lv[level];
    const [form, ...numbers] = lv[level].split(' ');
    return forms[form].replace(/#/g, () => numbers.shift()).split('\n');
  }

  function skillEntry(id, level) {
    const s = skillTable[id];
    if (!s) return null;
    const levels = Object.keys(s.lv).map(Number).sort((a, b) => a - b);
    // the exact level, or the nearest level the data has
    let use = levels.filter((x) => x <= level).pop();
    if (use == null) use = levels[0];
    // b: the name without the level, e: the English name (see partTitle)
    const out = { n: T.skillTitle(s.n, level), b: s.n, e: s.e, d: s.d, l: s.s.concat(use != null ? levelLines(s, use) : []), r: [] };
    SOURCE.set(out, ['skill', s.n]);
    return out;
  }

  const normalize = (s) => s.replace(/\s+/g, ' ').trim();

  function findInTable(name) {
    if (table[name]) return table[name];
    if (lineTable[name] && !lineTable[name].missing) return lineTable[name]; // keystones missing from the tree data
    const lower = name.toLowerCase();
    const key = Object.keys(table).find((k) => k.toLowerCase() === lower);
    return key ? table[key] : null;
  }

  // field: the row's data-field, with the number of the line and, if the line names a passive, the passive's number
  // ("stat.enchant.stat_2954116742|47471")
  function lookup(text, field = '') {
    const key = field + '\t' + text;
    if (!cache.has(key)) cache.set(key, findEntry(text, field));
    return cache.get(key);
  }

  function findEntry(text, field) {
    const granted = GAME === 'poe2' && /^stat\.skill\.(.*)$/.exec(field);
    if (granted) return grantedSkill(granted[1], text);
    const number = (/stat_(\d+)/.exec(field) || [])[1];
    if (lineTable[text]) return lineTable[text];
    const held = frames.map((rx) => rx.exec(text)).find(Boolean);
    if (held) return lookup(held[1], field);
    const head = heads.find(({ rx }) => rx.test(text));
    if (head) {
      const parts = unique([buffTable[head.key], ...explainedParts(text.replace(head.rx, ''))]);
      return parts.length > 1 ? { multi: parts } : parts[0];
    }
    // a skill or support gem that the data does not have: the explained words of the line, or a note
    const noSkill = () => markedWords(normalize(text)) || { n: text, l: [], r: [], missing: true, skillMissing: true };
    const sm = T.supportLine.exec(normalize(text));
    if (sm) {
      const id = supportTable[normalize(sm[2])];
      return (id && skillEntry(id, Number(sm[1]))) || noSkill();
    }
    const knownSkills = (skill) => [].concat(skill).filter((id) => skillTable[id]);
    const ownChance = T.triggerChance;
    // a fixed line that only looks like a passive's line ("1 Added Passive Skill is a Jewel Socket") skips the forms
    for (const { rx, loose, skill, lv } of notNames.has(normalize(text)) ? [] : matchers) {
      const m = rx.exec(text);
      if (!m) continue;
      if (skill != null) {
        const ids = knownSkills(skill);
        if (!ids.length) return noSkill();
        const found = ids.map((id) => skillEntry(id, Number(lv || m[1])));
        for (const e of found) {
          if (!/level|レベル/i.test(text)) e.n = e.b; // the line does not write the level
          e.l = e.l.filter((x) => !ownChance.test(x));
        }
        return findNamesInLine(normalize(text), number, ids, found);
      }
      const name = normalize(m[1]);
      const shared = numberTable[field.split('|')[1]];
      const found = shared && normalize(shared.n).toLowerCase() === name.toLowerCase() ? shared : findInTable(name);
      if (found) return found;
      // not a passive, but a word that the game explains ("Allocates 2 Sinister Jewel sockets")
      if (!loose) return markedWords(normalize(text)) || { n: name, l: [], r: [], missing: true };
    }
    for (const rx of skillLines) {
      const { name, level } = (rx.exec(text) || {}).groups || {};
      const id = name && skillNames[normalize(name)];
      const entry = id && (level ? skillEntry(id, Number(level)) : nameEntry(id));
      if (entry) return entry;
    }
    const found = findNamesInLine(normalize(text), number);
    // a rune's line with other items before it ("Wand or Staff: 8% of Damage taken Recouped as Life")
    const rest = !found && GAME === 'poe2' && /^[^:：]+[:：]\s*(.+)$/.exec(text);
    return rest ? lookup(rest[1], field) : found;
  }

  // POE2: the skill that an item grants (see SKILL_ROW: "スキルを付与 レベル4 ボーンブラスト", data-field "stat.skill.bone_blast"):
  // the game's explanation of the skill, and of the short words in it. A skill without an id ("stat.skill.": the skill of the
  // item's kind, "スキルを付与 レイズシールド") or with one that the data does not have ("stat.skill.new_unlisted_skill") is
  // found by its name.
  function grantedSkill(id, text) {
    if (!grantTable) return null; // data made before 1.4.2
    const t = normalize(text);
    const name = normalize((T.grantLine.exec(t) || [])[1] || t);
    const parts = (grantTable[id] || grantTable[grantNames.get(name)] || []).map((k) => buffTable[k]).filter(Boolean);
    if (!parts.length) return { n: name, l: [], r: [], missing: true, skillMissing: true };
    return parts.length > 1 ? { multi: parts } : parts[0];
  }

  // POE2: a skill that an item grants, as the trade site's data of the item has it: the skill's tags and values (level, cost,
  // times), its description and the numbers of its level, then the parts of the skill ("コア", "爆発"), each with its numbers.
  // The page's own data cannot be read, so the data is asked from the site (the address that the page gets its items from),
  // for up to CONFIG.itemData.batch items of the page at a time, when a row of such a skill is first hovered.
  // the page's language and the trade site's item id ("ja:…"; pathofexile2.com changes the language without loading the
  // page again) -> the item's data (null: the site does not have it any more)
  const itemData = new Map();
  const itemWaits = new Map(); // the same key -> the request that gets its data
  let itemNextAt = 0; // no request before this time (after the site refused one, or one failed)

  // the id of the trade site's item that a row is in
  function itemId(row) {
    const r = row.closest('[data-id]');
    return r ? r.getAttribute('data-id') : '';
  }

  // asks the site for the data of this item and of the page's other items with a granted skill that it does not have yet
  function loadItems(first) {
    const D = CONFIG.itemData;
    const lang = LANG;
    const key = (id) => lang + ':' + id;
    const ids = unique([first, ...[...document.querySelectorAll('[data-id]')].filter((r) => r.querySelector(SKILL_ROW))
      .map((r) => r.getAttribute('data-id'))]).filter((id) => id && !itemData.has(key(id)) && !itemWaits.has(key(id))).slice(0, D.batch);
    if (!ids.length || Date.now() < itemNextAt) return Promise.resolve();
    const ask = siteRequest();
    const job = (async () => {
      try {
        const r = await fetch(API + '/fetch/' + ids.join(',') + '?realm=poe2', ask);
        if (!r.ok) {
          itemNextAt = Date.now() + (r.status === 429 ? Number(r.headers.get('Retry-After')) || D.retrySec : D.failSec) * 1000;
          return;
        }
        const j = await r.json();
        for (const x of j.result || []) if (x && x.id) itemData.set(key(x.id), x.item || null);
        for (const id of ids) if (!itemData.has(key(id))) itemData.set(key(id), null); // sold or taken down
      } catch (e) {
        itemNextAt = Date.now() + D.failSec * 1000;
      } finally {
        for (const id of ids) itemWaits.delete(key(id));
      }
    })();
    for (const id of ids) itemWaits.set(key(id), job);
    return job;
  }

  // The popup entry of a granted skill's row from the data of its item, or null (no data: the popup shows the skill's
  // description, see grantedSkill)
  async function itemSkill(row) {
    const id = itemId(row);
    if (!id) return null;
    const key = LANG + ':' + id;
    if (!itemData.has(key)) {
      const wait = itemWaits.get(key) || loadItems(id);
      await Promise.race([wait, new Promise((r) => setTimeout(r, (TEST && TEST.itemWaitMs) || CONFIG.itemData.waitMs))]);
    }
    const item = itemData.get(key);
    return item ? skillOfItem(item, row) : null;
  }

  // the item's skill of this row: the one with the row's name, or (the row writes another name: "スケルトンウォーリアーミニオン",
  // the skill "スケルトンウォーリアー") the one in the row's place, as the item's skill rows are in the order of its skills
  function skillOfItem(item, row) {
    const skills = (item.socketedItems || []).filter((g) => g && g.gemTabs);
    const key = (x) => normalize(stripMarkup(String(x || ''))).toLowerCase();
    const t = normalize(rowText(row));
    const name = key((T.grantLine.exec(t) || [])[1] || t);
    let g = skills.find((x) => key(x.typeLine) === name || key(x.baseType) === name);
    if (!g) {
      const rows = [...row.closest('[data-id]').querySelectorAll(SKILL_ROW)];
      g = skills.length === rows.length ? skills[rows.indexOf(row)] : skills.length === 1 ? skills[0] : null;
    }
    return g ? itemSkillEntry(g) : null;
  }

  // A skill as the game shows it (see itemSkill). The first page of its numbers is the skill's own when it has the skill's
  // name; the other pages are parts of their own, under their names.
  function itemSkillEntry(g) {
    const text = (x) => stripMarkup(String(x || '')).replace(/[[\]]/g, '').trim();
    const lines = (list) => (list || []).flatMap((x) => text(x).split('\n')).map((x) => x.trim()).filter(Boolean);
    const values = (list) => (list || []).map(propertyText).filter(Boolean);
    const pages = (g.gemTabs || []).flatMap((tab) => (tab.pages || [])
      .map((p) => ({ n: text(p.skillName || tab.name), d: values(p.properties), l: lines(p.stats), r: [] })));
    const main = { n: text(g.typeLine || g.baseType), d: [...values(g.properties), ...lines([g.secDescrText])], l: [], r: [] };
    if (pages.length && pages[0].n === main.n) {
      const p = pages.shift();
      main.d.push(...p.d);
      main.l = p.l;
    }
    const parts = [main, ...pages.filter((p) => p.d.length || p.l.length)];
    return parts.length > 1 ? { multi: parts } : main;
  }

  // a value of a skill as the trade site writes it: "レベル: 8", the skill's tags (no value), a form with holes ("{0}")
  function propertyText(p) {
    const name = stripMarkup(String((p && p.name) || '')).replace(/[[\]]/g, '').trim();
    const vals = ((p && p.values) || []).map((v) => stripMarkup(String(v && v[0])).trim());
    if (p.displayMode === 2) return ''; // a bar (the experience of a gem)
    if (p.displayMode === 3) return name.replace(/\{(\d+)\}/g, (m, i) => vals[Number(i)] || '');
    if (!vals.length) return name;
    return p.displayMode === 1 ? `${vals.join(', ')} ${name}` : `${name}: ${vals.join(', ')}`;
  }

  // Any other line: the keystones and skills named in it, and the buffs that its English text names
  // ("召喚したスケルトンはアバターオブファイヤーを持つ", "ヘラルドオブサンダーのマナリザーブ効率が20%増加する",
  // "ソケットされたゴーレムスキルをキャスト時に猛攻を10秒間獲得する"). Only names are explained: the game's reminder of a
  // line ("(ヒットによるダメージのみが…回収できる)") is not shown alone, as it would read as the line's explanation; a buff
  // named after a term has the term's reminder as its text (see pairLines). number: the line's number on the trade site.
  // ids, parts: the skills that the popup already has (the one that the line triggers), and their entries
  function findNamesInLine(text, number, ids = [], parts = []) {
    const shown = new Set(ids); // skill ids and entries already in the popup
    const put = (key, e) => {
      if (!e || shown.has(key) || parts.some((p) => (p.b || p.n) === e.n)) return;
      shown.add(key);
      parts.push(e);
    };
    for (const n of findNames(text)) {
      const kind = nameKinds[n];
      if (kind.k) put(kind.k, kind.k);
      else put(kind.s, nameEntry(kind.s));
    }
    for (const { rx, b, s, k, n: others } of pairMatchers) {
      if (!rx.test(text)) continue;
      for (const id of s || []) put(id, nameEntry(id));
      for (const n of k || []) {
        const e = lineTable[n] || table[n];
        if (e && !e.missing) put(e, e);
      }
      const other = others && others.includes(number); // this line does not mean the explained words
      for (const key of b || []) if (!other || !key.startsWith('word:')) put('buff:' + key, buffTable[key]);
      break;
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : { multi: parts };
  }

  // The words that the line marks and the game explains (see explainedWords)
  function markedWords(text) {
    const pair = pairMatchers.find(({ rx }) => rx.test(text));
    const parts = ((pair && pair.b) || []).filter((key) => key.startsWith('word:')).map((key) => buffTable[key]);
    return parts.length > 1 ? { multi: parts } : parts[0] || null;
  }

  function nameEntry(id) {
    const s = skillTable[id];
    if (!s) return null;
    const out = { n: s.n, e: s.e, d: s.d, l: s.s, r: [] };
    SOURCE.set(out, ['skill', s.n]);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Popup and button
  // ---------------------------------------------------------------------------
  const C = CONFIG.colors;
  const style = document.createElement('style');
  style.textContent = `
    .mpv-popup { position: fixed; z-index: 2147483000; display: none; box-sizing: border-box;
      max-width: ${CONFIG.popupMaxWidth}px; padding: 8px 12px; pointer-events: none;
      background: ${C.background}; border: 1px solid ${C.border}; border-radius: 4px;
      font-size: ${CONFIG.fontSize}px; line-height: 1.45; text-align: left; white-space: normal; }
    .mpv-name { color: ${C.name}; font-weight: bold; margin-bottom: 4px; }
    .mpv-line { color: ${C.effect}; }
    .mpv-desc { color: ${C.reminder}; margin-bottom: 4px; }
    .mpv-rem { color: ${C.reminder}; font-size: calc(1em - 1px); margin-top: 4px; }
    .mpv-note { color: ${C.note}; font-size: calc(1em - 1px); margin-top: 6px; }
    .mpv-part + .mpv-part { border-top: 1px solid ${C.border}; margin-top: 6px; padding-top: 6px; }
    .mpv-part + .mpv-part > :first-child { margin-top: 0; }
    .mpv-popup.mpv-cols { column-gap: ${CONFIG.popupColumnGap}px; }
    .mpv-col { flex: 1 1 0; min-width: 0; }
    .mpv-col + .mpv-col { border-left: 1px solid ${C.border}; padding-left: ${CONFIG.popupColumnGap}px; }
    .mpv-button { position: fixed; right: 12px; bottom: 12px; z-index: 2147483001; max-width: 360px;
      padding: 6px 12px; cursor: pointer; font-size: ${CONFIG.fontSize}px; text-align: left;
      color: ${C.buttonText}; background: ${C.buttonBackground}; border: 1px solid ${C.border}; border-radius: 4px; }
    .mpv-button[disabled] { cursor: default; }
    /* also where Windows shows no animation effects: nothing moves, only the colors change */
    .mpv-button.mpv-blink { animation: mpv-blink ${CONFIG.buttonBlinkMs}ms steps(1) infinite !important; }
    @keyframes mpv-blink {
      50%, 100% { color: ${C.buttonBlinkText}; background: ${C.buttonBlinkBackground}; border-color: ${C.buttonBlinkBackground}; }
    }
    .mpv-panel { position: fixed; right: 12px; bottom: ${CONFIG.historyPanel.bottom}px; z-index: 2147483001; display: none;
      box-sizing: border-box; width: ${CONFIG.historyPanel.width}px; max-width: calc(100vw - 24px); padding: 10px 12px;
      background: ${C.background}; border: 1px solid ${C.border}; border-radius: 4px; color: ${C.buttonText};
      font-size: ${CONFIG.fontSize}px; line-height: 1.6; text-align: left; white-space: normal; }
    .mpv-panel-title { color: ${C.name}; font-weight: bold; margin-bottom: 6px; }
    .mpv-panel-list { max-height: ${CONFIG.historyPanel.listMaxHeight}vh; overflow-y: auto; }
    .mpv-panel-head { color: ${C.name}; margin-top: 6px; }
    .mpv-panel-head:first-child { margin-top: 0; }
    .mpv-panel-head ~ .mpv-panel-item { padding-left: 10px; }
    .mpv-panel-bar { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
    .mpv-panel-bar button { cursor: pointer; padding: 2px 10px; font-size: ${CONFIG.fontSize}px;
      color: ${C.buttonText}; background: ${C.buttonBackground}; border: 1px solid ${C.border}; border-radius: 4px; }
    /* pathofexile2.com: nothing is shown on the site's pages that are not the trade site (see watchPage) */
    .mpv-away .mpv-popup, .mpv-away .mpv-button, .mpv-away .mpv-panel, .mpv-away .mpv-db { display: none !important; }
  `;
  document.head.appendChild(style);

  const popup = document.createElement('div');
  popup.className = 'mpv-popup';
  document.body.appendChild(popup);

  let button = null;
  // blink: it waits to be pressed
  function showButton(label, busy, blink) {
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'mpv-button';
      button.addEventListener('click', () => { if (!updating) updateData(); });
      document.body.appendChild(button);
    }
    button.textContent = label;
    button.disabled = !!busy;
    button.classList.toggle('mpv-blink', !!blink);
    button.style.display = '';
  }
  function hideButton() {
    if (!button || updating) return;
    button.style.display = 'none';
    button.classList.remove('mpv-blink');
  }

  function el(cls, text) {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = text;
    return d;
  }

  // The list of the names that an update no longer shows, and the update history (Tampermonkey menu)
  const panel = document.createElement('div');
  panel.className = 'mpv-panel';
  document.body.appendChild(panel);
  const two = (n) => String(n).padStart(2, '0');
  const timeText = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  const historyHead = (h) => `${timeText(h.at)} ${T.pages[h.lang] || h.lang} ${h.game === 'poe2' ? 'POE2' : 'POE1'}`;
  const itemText = ([kind, name]) => `${T.kinds[kind] || kind}: ${name}`;

  // groups: [{ head (optional), items: [[kind, name]] }]
  function showList(title, groups) {
    panel.textContent = '';
    panel.appendChild(el('mpv-panel-title', title));
    const list = el('mpv-panel-list', '');
    if (!groups.length) list.appendChild(el('mpv-panel-item', T.historyEmpty));
    for (const g of groups) {
      if (g.head) list.appendChild(el('mpv-panel-head', g.head));
      for (const item of g.items) list.appendChild(el('mpv-panel-item', itemText(item)));
    }
    panel.appendChild(list);
    const bar = el('mpv-panel-bar', '');
    const add = (label, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', onClick);
      bar.appendChild(b);
    };
    if (GM_getValue(KEY_HISTORY, []).length) add(T.historySave, () => { saveHistory(); panel.style.display = 'none'; });
    add(T.historyClose, () => { panel.style.display = 'none'; });
    panel.appendChild(bar);
    panel.style.display = 'block';
  }

  function showHistory() {
    showList(T.historyTitle, GM_getValue(KEY_HISTORY, []).map((h) => ({ head: historyHead(h), items: h.items })));
  }

  // the whole update history as a text file, into the browser's download folder
  function saveHistory() {
    const lines = [T.historyFileTitle, ''];
    for (const h of GM_getValue(KEY_HISTORY, [])) {
      lines.push(historyHead(h));
      for (const item of h.items) lines.push('  ' + itemText(item));
      lines.push('');
    }
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = T.historyFile;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // text: the line under the mouse
  function fillPopup(entry, text) {
    popup.textContent = '';
    if (!entry) {
      popup.appendChild(el('mpv-note', T.noData));
      return;
    }
    if (entry.multi) {
      // several names in one line: each one's effects, one under another (or in columns, see placePopup)
      for (const part of entry.multi) {
        const box = el('mpv-part', '');
        fillPart(part, box, text);
        popup.appendChild(box);
      }
      return;
    }
    fillPart(entry, popup, text);
  }

  // The name as the popup shows it. A name that the line does not write itself (the Japanese text of the game writes
  // some names differently in the item lines and in the data: "レッサーブルータルシュラインのバフを持つ" and the buff
  // "残忍なシュライン") also gets its English name, which the line's name usually comes from: "残忍なシュライン(Brutal
  // Shrine)". A support gem's line writes its name without "サポート". w: the only other ways of writing a marked word
  // that get the English name (see pairLines).
  function partTitle(entry, text) {
    const base = entry.b || entry.n;
    if (!entry.e || !base || !text) return entry.n;
    const squash = (s) => String(s).replace(/\s+/g, '');
    const line = squash(text);
    if (line.includes(squash(base)) || line.includes(squash(base.replace(/\s*(Support|サポート)$/i, '')))) return entry.n;
    if (entry.w && !entry.w.some((x) => line.includes(squash(x)))) return entry.n;
    return entry.n.replace(base, () => T.withEnglish(base, entry.e));
  }

  function fillPart(entry, box, text) {
    if (entry.n) box.appendChild(el('mpv-name', partTitle(entry, text)));
    if (entry.missing) box.appendChild(el('mpv-note', entry.skillMissing ? T.skillNotFound : T.notFound));
    for (const d of entry.d || []) box.appendChild(el('mpv-desc', d));
    for (const l of entry.l) box.appendChild(el('mpv-line', l));
    for (const r of unique(entry.r || [])) box.appendChild(el('mpv-rem', r)); // also for data made before 1.0.1
    if (entry.f && T.noJapanese) box.appendChild(el('mpv-note', T.noJapanese));
  }

  // n columns, each read from the top: the parts stay in their order, and the highest column is as low as that allows
  function setColumns(parts, n) {
    const heights = parts.map((p) => p.offsetHeight);
    popup.classList.toggle('mpv-cols', n > 1);
    popup.style.display = n > 1 ? 'flex' : 'block';
    if (n === 1) { if (parts.length) popup.replaceChildren(...parts); return; }
    const split = (limit) => {
      const cols = [];
      let room = 0;
      parts.forEach((p, i) => {
        if (!cols.length || heights[i] > room) { cols.push([]); room = limit; }
        cols[cols.length - 1].push(p);
        room -= heights[i];
      });
      return cols;
    };
    let limit = Math.max(...heights);
    while (split(limit).length > n) limit += 10;
    popup.replaceChildren(...split(limit).map((col) => {
      const box = el('mpv-col', '');
      box.append(...col);
      return box;
    }));
  }

  // the left edge of the text of a line of the trade page (the line's box is as wide as the item)
  function textLeft(row) {
    const s = textNode(row);
    const range = document.createRange();
    range.selectNodeContents(s);
    const r = range.getBoundingClientRect();
    return r.width || r.height ? r.left : s.getBoundingClientRect().left;
  }

  // The item's own lines: the lines next to the hovered one without a gap wider than CONFIG.itemLineGap px between
  // them (the next item's name and properties make a wider gap). rows: [[row, its box]] in the page's order.
  function itemRows(row, rows) {
    const i = rows.findIndex(([r]) => r === row);
    if (i < 0) return [];
    let lo = i, hi = i;
    while (lo > 0 && rows[lo][1].top - rows[lo - 1][1].bottom <= CONFIG.itemLineGap) lo--;
    while (hi < rows.length - 1 && rows[hi + 1][1].top - rows[hi][1].bottom <= CONFIG.itemLineGap) hi++;
    return rows.slice(lo, hi + 1);
  }

  // Left of the lines (see CONFIG.popupSideGap), just above the hovered line (CONFIG.popupAbove), keeping all lines free,
  // or (a tall popup reaches other items) only the hovered item's lines; then just below the line in the same way; then
  // keeping only the hovered line free (a longer line of the item beside it is covered at its left end, not whole as
  // above the line). The lines kept free are also the items' names and properties.
  function placeBeside(row, rr, parts, vh, m) {
    const rows = [...document.querySelectorAll(ROW_SELECTOR + ', ' + ITEM_TEXT)].map((r) => [r, r.getBoundingClientRect()])
      .filter(([, b]) => b.height > 0);
    const own = itemRows(row, rows);
    const sides = CONFIG.popupAbove ? [false, true] : [true, false];
    for (const avoids of [[rows, own], [[[row, rr]]]]) {
      for (const below of sides) for (const avoid of avoids) if (fitBeside(row, rr, parts, vh, m, avoid, below)) return true;
    }
    return false;
  }

  // The popup's right edge just left of the text of the lines of avoid beside it; false where it does not fit.
  function fitBeside(row, rr, parts, vh, m, avoid, below) {
    const gap = CONFIG.popupSideGap;
    let right = textLeft(row) - gap;
    for (let tries = 0; tries < 4; tries++) {
      const room = right - m;
      if (room < CONFIG.popupSideMinWidth) return false;
      setColumns(parts, 1);
      popup.style.maxWidth = Math.floor(Math.min(CONFIG.popupMaxWidth, room)) + 'px';
      let pr = popup.getBoundingClientRect();
      if (pr.height > vh - m * 2) {
        // taller than the screen: two columns, each at least as wide as the narrowest popup
        if (parts.length < 2 || room < CONFIG.popupSideMinWidth * 2 + CONFIG.popupColumnGap) return false;
        setColumns(parts, 2);
        popup.style.maxWidth = Math.floor(Math.min(CONFIG.popupColumnsMaxWidth, room)) + 'px';
        pr = popup.getBoundingClientRect();
        if (pr.height > vh - m * 2) return false;
      }
      const want = below ? rr.bottom + CONFIG.popupGap : rr.top - CONFIG.popupGap - pr.height;
      if (!below && CONFIG.popupAbove && want < m) return false; // no room above the line: just below it
      const top = Math.max(m, Math.min(want, vh - m - pr.height));
      // a longer line beside the popup moves it further left
      let edge = right;
      for (const [r, b] of avoid) if (b.bottom > top && b.top < top + pr.height) edge = Math.min(edge, textLeft(r) - gap);
      if (edge >= right) {
        popup.style.left = Math.floor(right - pr.width) + 'px';
        popup.style.top = Math.round(top) + 'px';
        return true;
      }
      right = edge;
    }
    return false;
  }

  function placePopup(row) {
    const rr = row.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const m = CONFIG.screenMargin;
    const parts = [...popup.querySelectorAll('.mpv-part')];
    popup.style.left = '0px';
    popup.style.top = '0px';
    popup.style.fontSize = '';
    if (placeBeside(row, rr, parts, vh, m)) return;
    // not enough room left of the lines: just above the line, or just below it (CONFIG.popupAbove)
    setColumns(parts, 1);
    popup.style.maxWidth = Math.min(CONFIG.popupMaxWidth, vw - m * 2) + 'px';
    let pr = popup.getBoundingClientRect();
    // fits neither below nor above the line: more columns, so the popup does not cover the line
    const fits = (h) => rr.bottom + CONFIG.popupGap + h <= vh - m || rr.top - CONFIG.popupGap - h >= m;
    const most = Math.min(parts.length, vw < CONFIG.popupThreeColumnsFrom ? 2 : 3);
    let cols = 1;
    while (cols < most && !fits(pr.height)) {
      setColumns(parts, ++cols);
      popup.style.maxWidth = Math.min(CONFIG.popupColumnsMaxWidth / 2 * cols, vw - m * 2) + 'px';
      pr = popup.getBoundingClientRect();
    }
    for (let size = CONFIG.fontSize - 1; size >= CONFIG.popupMinFontSize && pr.height > vh - m * 2; size--) {
      popup.style.fontSize = size + 'px';
      setColumns(parts, cols);
      pr = popup.getBoundingClientRect();
    }
    let left = Math.min(Math.max(rr.left, m), vw - m - pr.width);
    const above = rr.top - CONFIG.popupGap - pr.height;
    const below = rr.bottom + CONFIG.popupGap;
    let top;
    if (CONFIG.popupAbove) top = above >= m ? above : below + pr.height <= vh - m ? below : Math.max(m, vh - m - pr.height);
    else top = below + pr.height <= vh - m ? below : above >= m ? above : Math.max(m, vh - m - pr.height);
    popup.style.left = Math.round(left) + 'px';
    popup.style.top = Math.round(top) + 'px';
  }

  function hidePopup() { popup.style.display = 'none'; currentRow = null; }

  // ---------------------------------------------------------------------------
  // Hover handling (event delegation, so lines added later by the page also work)
  // ---------------------------------------------------------------------------
  // The item lines, and (POE2) the skills that an item grants: the trade site writes each of those as one element in the
  // item's text ("スキルを付与 レベル4 ボーンブラスト"), with the skill's id in its data-field ("stat.skill.bone_blast"); the
  // skill of the item's kind has no data-field (shields: "スキルを付与 レイズシールド")
  const SKILL_ROW = '.item-popup__property--skill, [data-field^="stat.skill."]';
  const ITEM_TEXT = '.item-popup__header-line, .item-property'; // the item's name and properties: kept free, not hovered
  const ROW_SELECTOR = GAME === 'poe2' ? '.item-mod, ' + SKILL_ROW : '.item-mod';
  let currentRow = null;
  let timer = 0;

  // the element with the row's text: the row itself, if it has the data-field
  const textNode = (row) => (row.matches('[data-field]') ? row : row.querySelector('[data-field]') || row.querySelector('.s') || row);

  function rowText(row) {
    // the text may still have the game's markup ("レベル20[ColdAegis::20|冷気のイージス]をトリガーする")
    return normalize(stripMarkup(textNode(row).textContent || ''));
  }

  // a granted skill without a data-field: "stat.skill." (no id; it is found by its name, see grantedSkill)
  function rowField(row) {
    const s = textNode(row);
    if (s.dataset && s.dataset.field) return s.dataset.field;
    return GAME === 'poe2' && row.matches(SKILL_ROW) ? 'stat.skill.' : '';
  }

  let hoverToken = 0; // the newest hover: an older one that still waits for an item's data shows nothing
  document.addEventListener('mouseover', (ev) => {
    if (OTHER_LANG || !onTrade) return;
    const row = ev.target instanceof Element ? ev.target.closest(ROW_SELECTOR) : null;
    if (row === currentRow) return;
    clearTimeout(timer);
    const token = ++hoverToken;
    if (!row) { hidePopup(); return; }
    timer = setTimeout(async () => {
      let entry;
      if (!table) {
        if (!/Passive Skill|Allocates|Grants Level|Grants Skill|Trigger|Supported by Level|パッシブスキルを1個追加|を割り当てる|スキルを付与|をトリガー|サポートされる/i.test(rowText(row))) { hidePopup(); return; }
        entry = null;
      } else {
        entry = lookup(rowText(row), rowField(row));
        // POE2: a granted skill as the item's data has it (see itemSkill)
        if (GAME === 'poe2' && row.matches(SKILL_ROW)) {
          const skill = await itemSkill(row);
          if (token !== hoverToken) return;
          if (skill) entry = skill;
        }
        if (entry === null) { hidePopup(); return; }
      }
      fillPopup(entry, rowText(row));
      currentRow = row;
      placePopup(row);
    }, CONFIG.hoverDelayMs);
  }, true);

  window.addEventListener('scroll', () => { if (currentRow) placePopup(currentRow); }, true);
  window.addEventListener('resize', () => { if (currentRow) placePopup(currentRow); });

  // ---------------------------------------------------------------------------
  // POEDB button (top left; the frame around it moves it, the inside opens POEDB)
  // ---------------------------------------------------------------------------
  const KEY_DB_POS = 'dbButtonPos'; // { left, top } in px, the same for POE1 and POE2
  let categories = null; // [{ id, text }] of the trade site's "Item Category", in the page's language
  let categoryTitle = ''; // the filter's title ("アイテムカテゴリー", "Item Category")

  let categoryLoads = 0; // the newest loadCategories (pathofexile2.com: the page's language can change meanwhile)
  async function loadCategories() {
    const n = ++categoryLoads;
    categories = null;
    categoryTitle = '';
    try {
      const r = await fetch(API + '/data/filters', siteRequest());
      const j = await r.json();
      if (n !== categoryLoads) return;
      const type = j.result.find((x) => x.id === 'type_filters');
      const cat = type && type.filters.find((x) => x.id === 'category');
      if (!cat) return;
      categoryTitle = String(cat.text || '').trim();
      categories = cat.option.options.filter((o) => o.id).map((o) => ({ id: o.id, text: String(o.text).trim() }));
    } catch (e) {
      console.warn('[Mouseover Detail Viewer] item categories could not be read', e); // the button opens the top page
    }
  }

  // "One-Handed Sword" and "One Handed Sword" are the same; the result's item class has no "Any"/"いずれかの"
  const squash = (s) => String(s).toLowerCase().replace(/[\s\-‐_・]/g, '');
  function categoryIdOf(text) {
    if (!categories || !text) return null;
    const t = squash(text);
    if (!t) return null;
    const exact = categories.find((c) => squash(c.text) === t);
    if (exact) return exact.id;
    const ends = categories.filter((c) => squash(c.text).endsWith(t)).sort((a, b) => a.text.length - b.text.length);
    return ends.length ? ends[0].id : null;
  }

  function searchedCategory() {
    // 1. the "Item Category" filter of the search
    const title = categoryTitle && [...document.querySelectorAll('.filter-title')].find((e) => e.textContent.trim() === categoryTitle);
    const filter = title && title.closest('.filter');
    if (filter) {
      const picked = filter.querySelector('.multiselect__single');
      const input = filter.querySelector('.multiselect__input');
      const id = categoryIdOf((picked && picked.textContent) || (input && input.value));
      if (id) return id;
    }
    // 2. the item class shown on the first result ("弓", "Bow"); it is the first line of the item that has no value
    // (pathofexile2.com writes the game's words in one more span, span.keyword: "ワンド" too)
    const first = document.querySelector('.resultset .item-popup__content > .item-popup__property');
    if (first && first.querySelectorAll('span:not(.keyword)').length <= 2) { // "Physical Damage: 32-96" has more spans
      const id = categoryIdOf(first.textContent);
      if (id) return id;
    }
    return null;
  }

  function poedbUrl() {
    const base = CONFIG.poedb[GAME] + (CONFIG.poedb.lang[LANG] || CONFIG.poedb.lang.en) + '/';
    const id = searchedCategory();
    const page = id && CONFIG.poedbPages[GAME][id];
    return page ? base + page : base;
  }

  let dbButton = null; // { box, link } (see makeDbButton)
  // the POEDB button's texts, in the page's language
  function dbTexts() {
    if (!dbButton) return;
    dbButton.box.title = T.dbMove;
    dbButton.link.title = T.dbOpen;
    dbButton.link.setAttribute('aria-label', T.dbOpen);
    dbButton.link.href = poedbUrl();
  }

  function makeDbButton() {
    const B = CONFIG.dbButton;
    const css = document.createElement('style');
    css.textContent = `
      .mpv-db { position: fixed; z-index: ${B.zIndex}; box-sizing: border-box; padding: ${B.dragMargin}px;
        background: ${B.frame}; border: 1px dashed ${B.frameBorder}; border-radius: 8px; cursor: move;
        touch-action: none; user-select: none; }
      .mpv-db a { display: block; box-sizing: border-box; width: ${B.width}px; height: ${B.height}px; cursor: pointer;
        background: ${B.background}; border: 2px solid ${B.border}; border-radius: 6px; }
      .mpv-db a:hover { filter: brightness(1.25); }
      .mpv-db svg { display: block; width: 100%; height: 100%; }
    `;
    document.head.appendChild(css);

    const box = document.createElement('div');
    box.className = 'mpv-db';
    const link = document.createElement('a');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.href = poedbUrl();
    // a cylinder (the shape of a database) with "DB" on it
    link.innerHTML = `<svg viewBox="0 0 88 75" aria-hidden="true">
      <path d="M21,16 L21,56 A23,7 0 0 0 67,56 L67,16" fill="${B.iconFill}" stroke="${B.icon}" stroke-width="2"/>
      <path d="M21,30 A23,7 0 0 0 67,30" fill="none" stroke="${B.icon}" stroke-width="1.5"/>
      <path d="M21,44 A23,7 0 0 0 67,44" fill="none" stroke="${B.icon}" stroke-width="1.5"/>
      <ellipse cx="44" cy="16" rx="23" ry="7" fill="${B.iconTop}" stroke="${B.icon}" stroke-width="2"/>
      <text x="44" y="47" fill="${B.text}" font-size="17" font-weight="bold" font-family="sans-serif" text-anchor="middle">DB</text>
    </svg>`;
    // the address is decided when the link is about to be used, so it follows the current search
    const refresh = () => { link.href = poedbUrl(); };
    link.addEventListener('pointerenter', refresh);
    link.addEventListener('pointerdown', refresh);
    link.addEventListener('focus', refresh);
    box.appendChild(link);
    document.body.appendChild(box);
    dbButton = { box, link };
    dbTexts();

    const place = (left, top) => {
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const r = box.getBoundingClientRect();
      // keep it inside the window (for example after the window was made smaller)
      left = Math.min(Math.max(0, left), Math.max(0, vw - r.width));
      top = Math.min(Math.max(0, top), Math.max(0, vh - r.height));
      box.style.left = Math.round(left) + 'px';
      box.style.top = Math.round(top) + 'px';
      return { left: Math.round(left), top: Math.round(top) };
    };
    const saved = GM_getValue(KEY_DB_POS, null);
    let pos = place(saved ? saved.left : B.left, saved ? saved.top : B.top);

    // drag by the frame only; the inside is the link
    let drag = null;
    box.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || link.contains(ev.target)) return;
      drag = { x: ev.clientX - pos.left, y: ev.clientY - pos.top };
      box.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    box.addEventListener('pointermove', (ev) => {
      if (drag) pos = place(ev.clientX - drag.x, ev.clientY - drag.y);
    });
    const end = () => { if (drag) { drag = null; GM_setValue(KEY_DB_POS, pos); } };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => { pos = place(pos.left, pos.top); });
  }

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  let started = false;
  let shownPrefix = ''; // pathofexile2.com: the language folder of the address that the script works for (see watchPage)

  // the Tampermonkey menu, in the page's language (another language renames the entries: the same ids)
  function addMenu() {
    GM_registerMenuCommand(T.menuUpdate, () => { if (!OTHER_LANG) updateData(); }, { id: 'mpv-update' });
    GM_registerMenuCommand(T.menuHistory, showHistory, { id: 'mpv-history' });
  }

  // what works in Japanese and English only
  function useLanguage() {
    addMenu();
    loadTable();
    dailyCheck();
  }

  function start() {
    started = true;
    makeDbButton();
    loadCategories();
    document.addEventListener('visibilitychange', useOtherTabsData);
    window.addEventListener('focus', useOtherTabsData);
    if (!OTHER_LANG) useLanguage();
  }

  // pathofexile2.com changes the address without loading the page again. The script works on its trade pages only (on its
  // other pages, nothing is shown), in the language of the address: another language gets that language's popups, data
  // and menu (while the data is being updated, after the update).
  function watchPage() {
    const page = newSitePage();
    onTrade = !!page;
    document.documentElement.classList.toggle('mpv-away', !onTrade);
    if (!page) {
      if (currentRow) hidePopup();
    } else if (!started) {
      shownPrefix = page.prefix;
      setLanguage(page.lang);
      start();
    } else if (page.prefix !== shownPrefix && !updating) {
      shownPrefix = page.prefix;
      changeLanguage(page.lang);
    }
  }

  function changeLanguage(lang) {
    clearTimeout(timer);
    hoverToken++; // a hover that still waits for an item's data shows nothing
    hidePopup();
    hideButton();
    setLanguage(lang);
    dbTexts();
    loadCategories();
    if (!OTHER_LANG) useLanguage();
  }

  if (NEW_SITE) {
    watchPage();
    setInterval(watchPage, CONFIG.watchPageMs);
  } else {
    start();
  }

  // for testing from the console of a test page
  if (TEST) {
    TEST.api = { updateData, dailyCheck, loadTable, lookup, convertPoe1, convertPoe2, translateStats, buildIndex, GAME, LANG,
      showHistory, saveHistory, partTitle, fillPopup, placePopup, itemSkill, watchPage,
      state: () => ({ LANG, OTHER_LANG, onTrade, started, shownPrefix, KEY_CHECK, updating }) };
  }

  // ---------------------------------------------------------------------------
  // Brotli decoder: js/decode.min.js of https://github.com/google/brotli (v1.1.0) as it is, under this licence:
  //
  // Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.
  //
  // Permission is hereby granted, free of charge, to any person obtaining a copy
  // of this software and associated documentation files (the "Software"), to deal
  // in the Software without restriction, including without limitation the rights
  // to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  // copies of the Software, and to permit persons to whom the Software is
  // furnished to do so, subject to the following conditions:
  //
  // The above copyright notice and this permission notice shall be included in
  // all copies or substantial portions of the Software.
  //
  // THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  // IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  // FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
  // AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  // LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  // OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
  // THE SOFTWARE.
  // ---------------------------------------------------------------------------
  function brotliDecode() {
    // eslint-disable-next-line
    return (()=>{const f=Int32Array.from([256,402,436,468,500,534,566,598,630,662,694,726,758,790,822,854,886,920,952,984,1016,1048,1080]),w=Int32Array.from([1,2,3,4,0,5,17,6,16,7,8,9,10,11,12,13,14,15]),b=Int32Array.from([0,3,2,1,0,0,0,0,0,0,3,3,3,3,3,3]),j=Int32Array.from([0,0,0,0,-1,1,-2,2,-3,3,-1,1,-2,2,-3,3]),l=Int32Array.from([131072,131076,131075,196610,131072,131076,131075,262145,131072,131076,131075,196610,131072,131076,131075,262149]),m=Int32Array.from([1,5,9,13,17,25,33,41,49,65,81,97,113,145,177,209,241,305,369,497,753,1265,2289,4337,8433,16625]),p=Int32Array.from([2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,6,6,7,8,9,10,11,12,13,24]),q=Int16Array.from([0,0,0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,7,8,9,10,12,14,24]),o=Int16Array.from([0,0,0,0,0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,7,8,9,10,24]),n=new Int16Array(2816);function g(f){let w=-1,b=16;for(;b>0;)f>>>b!=0&&(w+=b,f>>>=b),b>>=1;return w+f}function k(f,w,b){return 16+w+2*(b<<f)}function s(f,w,b){if(f<b+(2<<w))throw new Error("maxDistance is too small");const j=4+(f-b>>w),l=g(j)-1;return((l-1<<1|j>>l&1)-1<<w)+(1<<w)+b+16}function v(f,w){if(0!==f.j)throw new Error("State MUST be uninitialized");f.l=new Int32Array(3091),f.l[0]=7,f.m=3;const b=s(2147483644,3,120);f.p=new Int8Array(b),f.q=new Int32Array(b),f.input=w,function(f){f.o=new Int8Array(4160),f.g=0,f.k=new Int16Array(2080),f.s=32,f.v=2048,f.t=0,M(f)}(f),f.j=1}function t(f){if(f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),0!==J(f,1)){const w=J(f,3);return 0===w?1:J(f,w)+(1<<w)}return 0}function e(f,w,b){let j=f[w];const l=b.g>>>b.s;j+=255&l;const m=f[j]>>16,p=65535&f[j];if(m<=8)return b.s+=m,p;j+=p;return j+=(l&(1<<m)-1)>>>8,b.s+=8+(f[j]>>16),65535&f[j]}function d(f,w,b){b.s>=16&&(b.g=b.k[b.v++]<<16|b.g>>>16,b.s-=16);const j=e(f,w,b),l=p[j];return b.s>=16&&(b.g=b.k[b.v++]<<16|b.g>>>16,b.s-=16),m[j]+(l<=16?J(b,l):_(b,l))}function H(f,w){const b=f[w];for(;w>0;w--)f[w]=f[w-1];f[0]=b}function a(f,w,b,j,l){const m=new Int32Array(w),p=new Int32Array(4),q=1+g(f-1),o=J(l,2)+1;for(let f=0;f<o;f++){l.s>=16&&(l.g=l.k[l.v++]<<16|l.g>>>16,l.s-=16);const b=J(l,q);if(b>=w)throw new Error("Can't readHuffmanCode");p[f]=b}!function(f,w){for(let b=0;b<w-1;++b)for(let j=b+1;j<w;++j)if(f[b]===f[j])throw new Error("Duplicate simple Huffman code symbol")}(p,o);let n=o;switch(4===o&&(n+=J(l,1)),n){case 1:m[p[0]]=1;break;case 2:m[p[0]]=1,m[p[1]]=1;break;case 3:m[p[0]]=1,m[p[1]]=2,m[p[2]]=2;break;case 4:m[p[0]]=2,m[p[1]]=2,m[p[2]]=2,m[p[3]]=2;break;case 5:m[p[0]]=1,m[p[1]]=2,m[p[2]]=3,m[p[3]]=3}return U(b,j,8,m,w)}function u(f,b,j,m,p){const q=new Int32Array(f),o=new Int32Array(18);let n=32,g=0;for(let f=b;f<18&&n>0;f++){const b=w[f];p.s>=16&&(p.g=p.k[p.v++]<<16|p.g>>>16,p.s-=16);const j=p.g>>>p.s&15;p.s+=l[j]>>16;const m=65535&l[j];o[b]=m,0!==m&&(n-=32>>m,g++)}if(0!==n&&1!==g)throw new Error("Corrupted Huffman code histogram");return function(f,w,b,j){let l=0,m=8,p=0,q=0,o=32768;const n=new Int32Array(33);for(U(n,n.length-1,5,f,18);l<w&&o>0;){j.v>2030&&E(j),j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16);const f=j.g>>>j.s&31;j.s+=n[f]>>16;const g=65535&n[f];if(g<16)p=0,b[l++]=g,0!==g&&(m=g,o-=32768>>g);else{const f=g-14;let n=0;16===g&&(n=m),q!==n&&(p=0,q=n);const k=p;p>0&&(p-=2,p<<=f),j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16),p+=J(j,f)+3;const s=p-k;if(l+s>w)throw new Error("symbol + repeatDelta > numSymbols");for(let f=0;f<s;f++)b[l++]=q;0!==q&&(o-=s<<15-q)}}if(0!==o)throw new Error("Unused space");b.fill(0,l,w)}(o,f,q,p),U(j,m,8,q,f)}function z(f,w,b,j,l){l.v>2030&&E(l),l.s>=16&&(l.g=l.k[l.v++]<<16|l.g>>>16,l.s-=16);const m=J(l,2);return 1===m?a(f,w,b,j,l):u(w,m,b,j,l)}function h(w,b,j){j.v>2030&&E(j);const l=t(j)+1;if(1===l)return b.fill(0,0,w),l;j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16);let m=0;0!==J(j,1)&&(m=J(j,4)+1);const p=l+m,q=f[p+31>>5],o=new Int32Array(q+1),n=o.length-1;z(p,p,o,n,j);for(let f=0;f<w;){j.v>2030&&E(j),j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16);const l=e(o,n,j);if(0===l)b[f]=0,f++;else if(l<=m){j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16);let m=(1<<l)+J(j,l);for(;0!==m;){if(f>=w)throw new Error("Corrupted context map");b[f]=0,f++,m--}}else b[f]=l-m,f++}return j.s>=16&&(j.g=j.k[j.v++]<<16|j.g>>>16,j.s-=16),1===J(j,1)&&function(f,w){const b=new Int32Array(256);for(let f=0;f<256;f++)b[f]=f;for(let j=0;j<w;j++){const w=255&f[j];f[j]=b[w],0!==w&&H(b,w)}}(b,w),l}function i(f,w,b){const j=f.H,l=4+2*w;f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);let m=e(f.l,2*w,f);const p=d(f.l,2*w+1,f);return 1===m?m=j[l+1]+1:0===m?m=j[l]:m-=2,m>=b&&(m-=b),j[l]=j[l+1],j[l+1]=m,p}function r(f){f.u=i(f,0,f.h);const w=f.H[5];f.i=w<<6,f.I=255&f.R[f.i];const b=f.K[w];f.T=b<<9,f.W=f.T+256}function I(f){f.B=i(f,1,f.Y),f.S=f.H[7]}function R(f){f.A=i(f,2,f.V),f.D=f.H[9]<<2}function K(f){if(0!==f.F)return f.P=10,void(f.j=12);f.U=new Int32Array(0),f.C=new Int32Array(0),f.J=new Int32Array(0),f.v>2030&&E(f),function(f){if(f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),f.F=J(f,1),f._=0,f.M=0,f.X=0,0!==f.F&&0!==J(f,1))return;const w=J(f,2)+4;if(7===w){if(f.X=1,0!==J(f,1))throw new Error("Corrupted reserved bit");const w=J(f,2);if(0===w)return;for(let b=0;b<w;b++){f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const j=J(f,8);if(0===j&&b+1===w&&w>1)throw new Error("Exuberant nibble");f._|=j<<8*b}}else for(let b=0;b<w;b++){f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const j=J(f,4);if(0===j&&b+1===w&&w>4)throw new Error("Exuberant nibble");f._|=j<<4*b}f._++,0===f.F&&(f.M=J(f,1))}(f),0===f._&&0===f.X||(0!==f.M||0!==f.X?(G(f),f.j=0!==f.X?5:6):f.j=3,0===f.X&&(f.G+=f._,f.G>1<<30&&(f.G=1<<30),f.O<f.Z&&function(f){let w=f.Z;if(w>f.G){const b=f.G;for(;w>>1>b;)w>>=1;0===f.F&&w<16384&&f.Z>=16384&&(w=16384)}if(w<=f.O)return;const b=new Int8Array(w+37);0!==f.L.length&&b.set(f.L.subarray(0,f.O),0),f.L=b,f.O=w}(f)))}function T(f,w,b){let j=f.l[2*w];if(b<=1)return f.l[2*w+1]=j,f.l[2*w+2]=j,1<<28;const l=b+2;j+=z(l,l,f.l,2*w,f),f.l[2*w+1]=j;return j+=z(26,26,f.l,2*w+1,f),f.l[2*w+2]=j,d(f.l,2*w+1,f)}function c(f){f.h=t(f)+1,f.u=T(f,0,f.h),f.Y=t(f)+1,f.B=T(f,1,f.Y),f.V=t(f)+1,f.A=T(f,2,f.V),f.v>2030&&E(f),f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),f.N=J(f,2),f.$=J(f,4)<<f.N,f.K=new Int8Array(f.h);for(let w=0;w<f.h;){const b=Math.min(w+96,f.h);for(;w<b;++w)f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),f.K[w]=J(f,2);f.v>2030&&E(f)}f.R=new Int8Array(f.h<<6);const w=h(f.h<<6,f.R,f);f.ff=1;for(let w=0;w<f.h<<6;w++)if(f.R[w]!==w>>6){f.ff=0;break}f.wf=new Int8Array(f.V<<2);const b=h(f.V<<2,f.wf,f);f.U=B(256,256,w,f),f.C=B(704,704,f.Y,f);let j=k(f.N,f.$,24),l=j;1===f.bf&&(j=k(f.N,f.$,62),l=s(2147483644,f.N,f.$)),f.J=B(j,l,b,f),function(f,w){const b=f.p,j=f.q,l=f.N,m=f.$,p=1<<l;let q=1,o=0,n=16;for(let f=0;f<m;++f)b[n]=0,j[n]=f+1,++n;for(;n<w;){const f=m+((2+o<<q)-4<<l)+1;for(let w=0;w<p;++w)b[n]=q,j[n]=f+w,++n;q+=o,o^=1}}(f,l),f.i=0,f.D=0,f.T=512*f.K[0],f.W=f.T+256,f.I=0,f.S=0,f.H[4]=1,f.H[5]=0,f.H[6]=1,f.H[7]=0,f.H[8]=1,f.H[9]=0}function y(f){const w=f.L;if(f._<=0)return X(f),void(f.j=2);const b=Math.min(f.O-f.jf,f._);if(function(f,w,b,j){if(0!=(7&f.s))throw new Error("Unaligned copyBytes");for(;32!==f.s&&0!==j;)w[b++]=f.g>>>f.s,f.s+=8,j--;if(0===j)return;const l=Math.min(x(f),j>>1);if(l>0){const m=f.v<<1,p=l<<1;w.set(f.o.subarray(m,m+p),b),b+=p,j-=p,f.v+=l}if(0===j)return;if(x(f)>0){for(f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);0!==j;)w[b++]=f.g>>>f.s,f.s+=8,j--;return void C(f,0)}for(;j>0;){const l=bf(f.input,w,b,j);if(-1===l)throw new Error("Unexpected end of input");b+=l,j-=l}}(f,w,f.jf,b),f._-=b,f.jf+=b,f.jf===f.O)return f.P=6,void(f.j=12);X(f),f.j=2}function W(f){const w=Math.min(f.lf-f.mf,f.pf-f.qf);return 0!==w&&(f.nf.set(f.L.subarray(f.qf,f.qf+w),f.gf+f.mf),f.mf+=w,f.qf+=w),f.mf<f.lf?1:0}function B(w,b,j,l){const m=f[b+31>>5],p=new Int32Array(j+j*m);let q=j;for(let f=0;f<j;++f)p[f]=q,q+=z(w,b,p,f,l);return p}function Y(f){let w=f.O;return 0!==f.kf&&(w=Math.min(w,f.qf+f.lf-f.mf)),w}function S(f,w){if(f.sf>2147483644)throw new Error("Invalid backward reference");const b=f.sf-f.maxDistance-1-f.vf;if(b<0)!function(f,w,b){-1===f.tf&&function(f){f.ef=new Int8Array(256);let w=8;for(;f.vf-1>>>w!=0;)w++;w-=8,f.tf=w;let b=0,j=0;for(;b<f.vf;){for(;f.df[j+1]<b;)j++;f.ef[b>>>w]=j,b+=1<<w}}(f);let j=f.ef[w>>>f.tf];for(;w>=f.df[j+1];)j++;if(f.vf>w+b)throw new Error("Invalid backward reference");f.m=f.m+1&3,f.H[f.m]=f.sf,f._-=b,f.Hf=j,f.af=w-f.df[j],f.uf=b,f.zf=0}(f,-b-1,f.hf),f.j=14;else{const j=L,l=f.hf;if(l>31)throw new Error("Invalid backward reference");const m=$[l];if(0===m)throw new Error("Invalid backward reference");let p=N[l];const q=b>>>m;p+=(b&(1<<m)-1)*l;const o=D;if(q>=o.if)throw new Error("Invalid backward reference");const n=function(f,w,b,j,l,m,p){let q=w;const o=m.rf,n=m.If,g=m.Rf,k=3*p,s=o[k],v=o[k+1],t=o[k+2];let e=g[s];const d=g[s+1];let H=g[t];const a=g[t+1];let u=v-11,z=v;(u<1||u>9)&&(u=0);(z<1||z>9)&&(z=0);for(;e!==d;)f[q++]=n[e++];u>l&&(u=l);j+=u,l-=u;let h=l-=z;for(;h>0;)f[q++]=b[j++],h--;if(10===v||11===v){let w=q-l;for(10===v&&(l=1);l>0;){const b=255&f[w];b<192?(b>=97&&b<=122&&(f[w]^=32),w+=1,l-=1):b<224?(f[w+1]^=32,w+=2,l-=2):(f[w+2]^=5,w+=3,l-=3)}}else if(21===v||22===v){let w=q-l;const b=m.Kf[p];let j=16777216-(32768&b)+(32767&b);for(;l>0;){let b=1;const m=255&f[w];if(m<128)j+=m,f[w]=127&j;else if(m<192);else if(m<224)if(l>=2){const l=f[w+1];j+=63&l|(31&m)<<6,f[w]=192|j>>6&31,f[w+1]=192&l|63&j,b=2}else b=l;else if(m<240)if(l>=3){const l=f[w+1],p=f[w+2];j+=63&p|(63&l)<<6|(15&m)<<12,f[w]=224|j>>12&15,f[w+1]=192&l|j>>6&63,f[w+2]=192&p|63&j,b=3}else b=l;else if(m<248)if(l>=4){const l=f[w+1],p=f[w+2],q=f[w+3];j+=63&q|(63&p)<<6|(63&l)<<12|(7&m)<<18,f[w]=240|j>>18&7,f[w+1]=192&l|j>>12&63,f[w+2]=192&p|j>>6&63,f[w+3]=192&q|63&j,b=4}else b=l;w+=b,l-=b,21===v&&(l=0)}}for(;H!==a;)f[q++]=n[H++];return q-w}(f.L,f.jf,j,p,l,o,q);if(f.jf+=n,f._-=n,f.jf>=w)return f.P=4,void(f.j=12);f.j=4}}function A(f,w){let b=f.jf;const j=b;for(;f.uf!==f.zf;){const j=w-b,l=f.df[f.Hf+1]-f.df[f.Hf]-f.af;let m=f.uf-f.zf;if(m>l&&(m=l),m>j&&(m=j),f.L.set(f.Tf[f.Hf].slice(f.af,f.af+m),b),b+=m,f.af+=m,f.zf+=m,m===l&&(f.Hf++,f.af=0),b>=w)break}return b-j}function V(f){if(0===f.j)throw new Error("Can't decompress until initialized");if(11===f.j)throw new Error("Can't decompress after close");if(1===f.j){const w=function(f){const w=f.bf;if(f.bf=0,f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),0===J(f,1))return 16;let b=J(f,3);return 0!==b?17+b:(b=J(f,3),0!==b?1===b?0===w?-1:(f.bf=1,1===J(f,1)?-1:(b=J(f,6),b<10||b>30?-1:b)):8+b:17)}(f);if(-1===w)throw new Error("Invalid 'windowBits' code");f.Z=1<<w,f.cf=f.Z-16,f.j=2}let w=Y(f),l=f.O-1,m=f.L;for(;10!==f.j;)switch(f.j){case 2:if(f._<0)throw new Error("Invalid metablock length");K(f),w=Y(f),l=f.O-1,m=f.L;continue;case 3:c(f),f.j=4;case 4:if(f._<=0){f.j=2;continue}f.v>2030&&E(f),0===f.B&&I(f),f.B--,f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const p=e(f.C,f.S,f)<<2,q=n[p],o=n[p+1],g=n[p+2];f.yf=n[p+3],f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const k=255&q;f.Wf=o+(k<=16?J(f,k):_(f,k)),f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const s=q>>8;f.hf=g+(s<=16?J(f,s):_(f,s)),f.Bf=0,f.j=7;case 7:if(0!==f.ff){for(;f.Bf<f.Wf;)if(f.v>2030&&E(f),0===f.u&&r(f),f.u--,f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),m[f.jf]=e(f.U,f.I,f),f.jf++,f.Bf++,f.jf>=w){f.P=7,f.j=12;break}}else{let b=255&m[f.jf-1&l],j=255&m[f.jf-2&l];for(;f.Bf<f.Wf;){f.v>2030&&E(f),0===f.u&&r(f);const l=O[f.T+b]|O[f.W+j],p=255&f.R[f.i+l];if(f.u--,j=b,f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),b=e(f.U,p,f),m[f.jf]=b,f.jf++,f.Bf++,f.jf>=w){f.P=7,f.j=12;break}}}if(7!==f.j)continue;if(f._-=f.Wf,f._<=0){f.j=4;continue}let v=f.yf;if(v<0)f.sf=f.H[f.m];else{f.v>2030&&E(f),0===f.A&&R(f),f.A--,f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16);const w=255&f.wf[f.D+v];if(v=e(f.J,w,f),v<16){const w=f.m+b[v]&3;if(f.sf=f.H[w]+j[v],f.sf<0)throw new Error("Negative distance")}else{const w=f.p[v];let b;f.s+w<=32?b=J(f,w):(f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),b=w<=16?J(f,w):_(f,w)),f.sf=f.q[v]+(b<<f.N)}}if(f.maxDistance!==f.cf&&f.jf<f.cf?f.maxDistance=f.jf:f.maxDistance=f.cf,f.sf>f.maxDistance){f.j=9;continue}if(v>0&&(f.m=f.m+1&3,f.H[f.m]=f.sf),f.hf>f._)throw new Error("Invalid backward reference");f.Bf=0,f.j=8;case 8:let t=f.jf-f.sf&l,d=f.jf;const H=f.hf-f.Bf,a=t+H,u=d+H;if(a<l&&u<l){if(H<12||a>d&&u>t)for(let f=0;f<H;f+=4)m[d++]=m[t++],m[d++]=m[t++],m[d++]=m[t++],m[d++]=m[t++];else m.copyWithin(d,t,a);f.Bf+=H,f._-=H,f.jf+=H}else for(;f.Bf<f.hf;)if(m[f.jf]=m[f.jf-f.sf&l],f._--,f.jf++,f.Bf++,f.jf>=w){f.P=8,f.j=12;break}8===f.j&&(f.j=4);continue;case 9:S(f,w);continue;case 14:if(f.jf+=A(f,w),f.jf>=w)return f.P=14,void(f.j=12);f.j=4;continue;case 5:for(;f._>0;)f.v>2030&&E(f),f.s>=16&&(f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16),J(f,8),f._--;f.j=2;continue;case 6:y(f);continue;case 12:f.pf=Math.min(f.jf,f.O),f.j=13;case 13:if(0===W(f))return;f.jf>=f.cf&&(f.maxDistance=f.cf),f.jf>=f.O&&(f.jf>f.O&&m.copyWithin(0,f.O,f.jf),f.jf&=l,f.qf=0),f.j=f.P;continue;default:throw new Error("Unexpected state "+wf(f.j))}if(10===f.j){if(f._<0)throw new Error("Invalid metablock length");G(f),C(f,1)}}!function(f){const w=new Int16Array(24),b=new Int16Array(24);b[0]=2;for(let f=0;f<23;++f)w[f+1]=w[f]+(1<<q[f]),b[f+1]=b[f]+(1<<o[f]);for(let j=0;j<704;++j){let l=j>>>6,m=-4;l>=2&&(l-=2,m=0);const p=(170064>>>2*l&3)<<3|j>>>3&7,n=(156228>>>2*l&3)<<3|7&j,g=b[n],k=m+(g>4?3:g-2),s=4*j;f[s]=q[p]|o[n]<<8,f[s+1]=w[p],f[s+2]=b[n],f[s+3]=k}}(n);const D=new function(f,w,b){this.if=0,this.rf=new Int32Array(0),this.If=new Int8Array(0),this.Rf=new Int32Array(0),this.Kf=new Int16Array(0),this.if=f,this.rf=new Int32Array(3*f),this.Kf=new Int16Array(f),this.If=new Int8Array(w),this.Rf=new Int32Array(b+1)}(121,167,50);function F(f,w){let b=1<<w-1;for(;0!=(f&b);)b>>=1;return(f&b-1)+b}function Q(f,w,b,j,l){do{f[w+(j-=b)]=l}while(j>0)}function P(f,w,b){let j=1<<w-b;for(;w<15&&(j-=f[w],!(j<=0));)w++,j<<=1;return w-b}function U(f,w,b,j,l){const m=f[w];let p;const q=new Int32Array(l),o=new Int32Array(16),n=new Int32Array(16);let g;for(g=0;g<l;g++)o[j[g]]++;n[1]=0;for(let f=1;f<15;f++)n[f+1]=n[f]+o[f];for(g=0;g<l;g++)0!==j[g]&&(q[n[j[g]]++]=g);let k=b,s=1<<k,v=s;if(1===n[15]){for(p=0;p<v;p++)f[m+p]=q[0];return v}p=0,g=0;for(let w=1,j=2;w<=b;w++,j<<=1)for(;o[w]>0;o[w]--)Q(f,m+p,j,s,w<<16|q[g++]),p=F(p,w);const t=v-1;let e=-1,d=m;for(let w=b+1,j=2;w<=15;w++,j<<=1)for(;o[w]>0;o[w]--)(p&t)!==e&&(d+=s,k=P(o,w,b),s=1<<k,v+=s,e=p&t,f[m+e]=k+b<<16|d-m-e),Q(f,d+(p>>b),j,s,w-b<<16|q[g++]),p=F(p,w);return v}function E(f){if(0!==f.t){if(x(f)>=-2)return;throw new Error("No more input")}const w=f.v<<1;let b=4096-w;for(f.o.copyWithin(0,w,4096),f.v=0;b<4096;){const w=4096-b,j=bf(f.input,f.o,b,w);if(j<=0){f.t=1,f.Yf=b,b+=1;break}b+=j}!function(f,w){const b=f.o,j=w>>1,l=f.k;for(let f=0;f<j;++f)l[f]=255&b[2*f]|(255&b[2*f+1])<<8}(f,b)}function C(f,w){if(0===f.t)return;const b=(f.v<<1)+(f.s+7>>3)-4;if(b>f.Yf)throw new Error("Read after end");if(0!==w&&b!==f.Yf)throw new Error("Unused bytes after end")}function J(f,w){const b=f.g>>>f.s&(1<<w)-1;return f.s+=w,b}function _(f,w){const b=J(f,16);return f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16,b|J(f,w-16)<<16}function M(f){f.v>2030&&E(f),C(f,0),f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16,f.g=f.k[f.v++]<<16|f.g>>>16,f.s-=16}function X(f){32===f.s&&M(f)}function G(f){const w=32-f.s&7;if(0!==w){if(0!==J(f,w))throw new Error("Corrupted padding bits")}}function x(f){let w=2048;return 0!==f.t&&(w=f.Yf+1>>1),w-f.v}!function(f,w,b,j,l){const m=j.length;let p=1,q=0;for(let b=0;b<m;++b){const l=j.charCodeAt(b);35===l?w[p++]=q:f[q++]=l}for(let f=0;f<363;++f)b[f]=l.charCodeAt(f)-32}(D.If,D.Rf,D.rf,'# #s #, #e #.# the #.com/#\xc2\xa0# of # and # in # to #"#">#\n#]# for # a # that #. # with #\'# from # by #. The # on # as # is #ing #\n\t#:#ed #(# at #ly #="# of the #. This #,# not #er #al #=\'#ful #ive #less #est #ize #ous #',"     !! ! ,  *!  &!  \" !  ) *   * -  ! # !  #!*!  +  ,$ !  -  %  .  / #   0  1 .  \"   2  3!*   4%  ! # /   5  6  7  8 0  1 &   $   9 +   :  ;  < '  !=  >  ?! 4  @ 4  2  &   A *# (   B  C& ) %  ) !*# *-% A +! *.  D! %'  & E *6  F  G% ! *A *%  H! D  I!+!  J!+   K +- *4! A  L!*4  M  N +6  O!*% +.! K *G  P +%(  ! G *D +D  Q +# *K!*G!+D!+# +G +A +4!+% +K!+4!*D!+K!*K");const O=new Int32Array(2048);function Z(){this.L=new Int8Array(0),this.K=new Int8Array(0),this.R=new Int8Array(0),this.wf=new Int8Array(0),this.p=new Int8Array(0),this.nf=new Int8Array(0),this.o=new Int8Array(0),this.k=new Int16Array(0),this.Sf=new Int32Array(0),this.H=new Int32Array(0),this.l=new Int32Array(0),this.U=new Int32Array(0),this.C=new Int32Array(0),this.J=new Int32Array(0),this.q=new Int32Array(0),this.Af=0,this.j=0,this.P=0,this.g=0,this.s=0,this.v=0,this.Yf=0,this.t=0,this._=0,this.F=0,this.M=0,this.X=0,this.u=0,this.h=0,this.B=0,this.Y=0,this.A=0,this.V=0,this.jf=0,this.maxDistance=0,this.m=0,this.ff=0,this.I=0,this.S=0,this.Bf=0,this.Wf=0,this.i=0,this.D=0,this.T=0,this.W=0,this.yf=0,this.$=0,this.N=0,this.sf=0,this.hf=0,this.cf=0,this.Z=0,this.O=0,this.G=0,this.gf=0,this.lf=0,this.mf=0,this.qf=0,this.pf=0,this.kf=0,this.bf=0,this.Vf=0,this.vf=0,this.Hf=0,this.af=0,this.uf=0,this.zf=0,this.Tf=new Array(0),this.df=new Int32Array(0),this.tf=0,this.ef=new Int8Array(0),this.input=null,this.L=new Int8Array(0),this.H=new Int32Array(10),this.H[0]=16,this.H[1]=15,this.H[2]=11,this.H[3]=4}!function(f,w,b){for(let w=0;w<256;++w)f[w]=63&w,f[512+w]=w>>2,f[1792+w]=2+(w>>6);for(let b=0;b<128;++b)f[1024+b]=4*(w.charCodeAt(b)-32);for(let w=0;w<64;++w)f[1152+w]=1&w,f[1216+w]=2+(1&w);let j=1280;for(let w=0;w<19;++w){const l=3&w,m=b.charCodeAt(w)-32;for(let w=0;w<m;++w)f[j++]=l}for(let w=0;w<16;++w)f[1792+w]=1,f[2032+w]=6;f[1792]=0,f[2047]=7;for(let w=0;w<256;++w)f[1536+w]=f[1792+w]<<3}(O,"         !!  !                  \"#$##%#$&'##(#)#++++++++++((&*'##,---,---,-----,-----,-----&#'###.///.///./////./////./////&#'# ","A/*  ':  & : $  \x81 @");let L=new Int8Array(0);const N=new Int32Array(32),$=new Int32Array(32);{const f=new Int8Array(122784),w=new Int32Array(25);!function(f,w,b,j,l,m){const p=function(f){let w=f.length,b=new Int8Array(w);for(let j=0;j<w;++j)b[j]=f.charCodeAt(j);return b}(w+b);if(p.length!==f.length)throw new Error("Corrupted brotli dictionary");let q=0;const o=j.length;for(let f=0;f<o;f+=2){const w=j.charCodeAt(f)-36,b=j.charCodeAt(f+1)-36;for(let f=0;f<w;++f)p[q]^=3,q++;for(let f=0;f<b;++f)p[q]^=236,q++}for(let f=0;f<m.length;++f)l[f]=m.charCodeAt(f)-65;f.set(p)}(f,'wjnfgltmojefofewab`h`lgfgbwbpkltlmozpjwf`jwzlsfmivpwojhfeqfftlqhwf{wzfbqlufqalgzolufelqnallhsobzojufojmfkfosklnfpjgfnlqftlqgolmdwkfnujftejmgsbdfgbzpevookfbgwfqnfb`kbqfbeqlnwqvfnbqhbaofvslmkjdkgbwfobmgmftpfufmmf{w`bpfalwkslpwvpfgnbgfkbmgkfqftkbwmbnfOjmhaoldpjyfabpfkfognbhfnbjmvpfq$*#(klogfmgptjwkMftpqfbgtfqfpjdmwbhfkbufdbnfpffm`boosbwktfoosovpnfmvejonsbqwiljmwkjpojpwdllgmffgtbzptfpwilapnjmgboploldlqj`kvpfpobpwwfbnbqnzellghjmdtjoofbpwtbqgafpwejqfSbdfhmltbtbz-smdnlufwkbmolbgdjufpfoemlwfnv`keffgnbmzql`hj`lmlm`follhkjgfgjfgKlnfqvofklpwbib{jmel`ovaobtpofppkboeplnfpv`kylmf233&lmfp`bqfWjnfqb`faovfelvqtffheb`fklsfdbufkbqgolpwtkfmsbqhhfswsbpppkjsqllnKWNOsobmWzsfglmfpbufhffseobdojmhplogejufwllhqbwfwltmivnswkvpgbqh`bqgejofefbqpwbzhjoowkbweboobvwlfufq-`lnwbohpklsulwfgffsnlgfqfpwwvqmalqmabmgefooqlpfvqo+phjmqlof`lnfb`wpbdfpnffwdlog-isdjwfnubqzefowwkfmpfmggqlsUjft`lsz2-3!?,b=pwlsfopfojfpwlvqsb`h-djesbpw`pp<dqbznfbm%dw8qjgfpklwobwfpbjgqlbgubq#effoilkmqj`hslqwebpw$VB.gfbg?,a=sllqajoowzsfV-P-tllgnvpw1s{8JmelqbmhtjgftbmwtbooofbgX3^8sbvotbufpvqf\'+$ tbjwnbppbqnpdlfpdbjmobmdsbjg"..#ol`hvmjwqllwtbohejqntjef{no!plmdwfpw13s{hjmgqltpwlloelmwnbjopbefpwbqnbsp`lqfqbjmeoltabazpsbmpbzp7s{85s{8bqwpellwqfbotjhjkfbwpwfswqjslqd,obhftfbhwlogElqn`bpwebmpabmhufqzqvmpivozwbph2s{8dlbodqftpoltfgdfjg>!pfwp6s{8-ip<73s{je#+pllmpfbwmlmfwvafyfqlpfmwqffgeb`wjmwldjewkbqn2;s{`bnfkjooalogyllnuljgfbpzqjmdejoosfbhjmjw`lpw0s{8ib`hwbdpajwpqloofgjwhmftmfbq?"..dqltIPLMgvwzMbnfpbofzlv#olwpsbjmibyy`logfzfpejpkttt-qjphwbapsqfu23s{qjpf16s{Aovfgjmd033/abooelqgfbqmtjogal{-ebjqob`hufqpsbjqivmfwf`kje+"sj`hfujo\'+! tbqnolqgglfpsvoo/333jgfbgqbtkvdfpslwevmgavqmkqfe`foohfzpwj`hklvqolppevfo21s{pvjwgfboQPP!bdfgdqfzDFW!fbpfbjnpdjqobjgp;s{8mbuzdqjgwjsp :::tbqpobgz`bqp*8#~sks<kfoowbootklnyk9\t),\x0e\t#233kboo-\t\tB4s{8svpk`kbw3s{8`qft),?,kbpk46s{eobwqbqf#%%#wfoo`bnslmwlobjgnjppphjswfmwejmfnbofdfwpsolw733/\x0e\t\x0e\t`lloeffw-sks?aq=fqj`nlpwdvjgafoogfp`kbjqnbwkbwln,jnd% ;1ov`h`fmw3338wjmzdlmfkwnopfoogqvdEQFFmlgfmj`h<jg>olpfmvooubpwtjmgQPP#tfbqqfozaffmpbnfgvhfmbpb`bsftjpkdvoeW109kjwppolwdbwfhj`haovqwkfz26s{$$*8*8!=npjftjmpajqgplqwafwbpffhW2;9lqgpwqffnboo53s{ebqn\x0elupalzpX3^-$*8!SLPWafbqhjgp*8~~nbqzwfmg+VH*rvbgyk9\n.pjy....sqls$*8\x0eojewW2:9uj`fbmgzgfaw=QPPsllomf`haoltW259gllqfuboW249ofwpebjolqbosloomlub`lopdfmf#\x0elxplewqlnfwjooqlpp?k0=slvqebgfsjmh?wq=njmj*\x7f"+njmfyk9\x04abqpkfbq33*8njoh#..=jqlmeqfggjphtfmwpljosvwp,ip,klozW119JPAMW139bgbnpffp?k1=iplm$/#$`lmwW129#QPPollsbpjbnllm?,s=plvoOJMFelqw`bqwW279?k2=;3s{"..?:s{8W379njhf975Ymj`fjm`kZlqhqj`fyk9\b$**8svqfnbdfsbqbwlmfalmg904Y\\le\\$^*8333/yk9\vwbmhzbqgaltoavpk965YIbub03s{\t\x7f~\t&@0&907YifeeF[SJ`bpkujpbdloepmltyk9\x05rvfq-`pppj`hnfbwnjm-ajmggfookjqfsj`pqfmw905YKWWS.132elwltloeFMG#{al{967YALGZgj`h8\t~\tf{jw906Yubqpafbw$~*8gjfw:::8bmmf~~?,Xj^-Obmdhn.^tjqfwlzpbggppfbobof{8\t\n~f`klmjmf-lqd336*wlmziftppbmgofdpqlle333*#133tjmfdfbqgldpallwdbqz`vwpwzofwfnswjlm-{no`l`hdbmd\'+$-63s{Sk-Gnjp`bobmolbmgfphnjofqzbmvmj{gjp`*8~\tgvpw`ojs*-\t\t43s{.133GUGp4^=?wbsfgfnlj((*tbdffvqlskjolswpklofEBRpbpjm.15WobapsfwpVQO#avoh`llh8~\x0e\tKFBGX3^*baaqivbm+2:;ofpkwtjm?,j=plmzdvzpev`hsjsf\x7f.\t"331*mgltX2^8X^8\tOld#pbow\x0e\t\n\nabmdwqjnabwk*x\x0e\t33s{\t~*8hl9\0effpbg=\x0ep9,,#X^8wloosovd+*x\tx\x0e\t#-ip$133sgvboalbw-ISD*8\t~rvlw*8\t\t$*8\t\x0e\t~\x0e1327132613251324132;132:13131312131113101317131613151314131;131:130313021301130013071306130513041320132113221323133:133;133413351336133713301331133213332:::2::;2::42::52::62::72::02::12::22::32:;:2:;;2:;42:;52:;62:;72:;02:;12:;22:;32:4:2:4;2:442:452:462:472:402:412:422:432:5:2:5;2:542:552:562:572:502:512:522:532:6:2:6;2:642:652:662:672:602:612:622:632333231720:73333::::`lnln/Mpfpwffpwbsfqlwlglkb`f`bgbb/]lajfmg/Abbp/Aujgb`bpllwqlelqlplollwqb`vbogjilpjgldqbmwjslwfnbgfafbodlrv/Efpwlmbgbwqfpsl`l`bpbabilwlgbpjmlbdvbsvfpvmlpbmwfgj`fovjpfoobnbzlylmbbnlqsjpllaqb`oj`foolgjlpklqb`bpj<[<\\<Q<\\<R<P=l<\\=l=o=n<\\<Q<Y<S<R<R=n<T<[<Q<R<X<R=n<R<Z<Y<R<Q<T=i<q<\\<Y<Y<]=g<P=g<~=g=m<R<^=g<^<R<q<R<R<]<s<R<W<T<Q<T<L<H<q<Y<p=g=n=g<r<Q<T<P<X<\\<{<\\<x<\\<q=o<r<]=n<Y<t<[<Y<U<Q=o<P<P<N=g=o<Z5m5f4O5j5i4K5i4U5o5h4O5d4]4C5f4K5m5e5k5d5h5i5h5o4K5d5h5k4D4_4K5h4I5j5k5f4O5f5n4C5k5h4G5i4D5k5h5d5h5f4D5h4K5f4D5o4X5f4K5i4O5i5j4F4D5f5h5j4A4D5k5i5i4X5d4Xejqpwujgflojdkwtlqognfgjbtkjwf`olpfaob`hqjdkwpnbooallhpsob`fnvpj`ejfoglqgfqsljmwubovfofufowbaofalbqgklvpfdqlvstlqhpzfbqppwbwfwlgbztbwfqpwbqwpwzofgfbwksltfqsklmfmjdkwfqqlqjmsvwbalvwwfqnpwjwofwllopfufmwol`bowjnfpobqdftlqgpdbnfppklqwpsb`fel`vp`ofbqnlgfoaol`hdvjgfqbgjlpkbqftlnfmbdbjmnlmfzjnbdfmbnfpzlvmdojmfpobwfq`lolqdqffmeqlmw%bns8tbw`kelq`fsqj`fqvofpafdjmbewfqujpjwjppvfbqfbpafoltjmgf{wlwboklvqpobafosqjmwsqfppavjowojmhppsffgpwvgzwqbgfelvmgpfmpfvmgfqpkltmelqnpqbmdfbggfgpwjoonlufgwbhfmbalufeobpkej{fglewfmlwkfqujftp`kf`hofdboqjufqjwfnprvj`hpkbsfkvnbmf{jpwdljmdnlujfwkjqgabpj`sfb`fpwbdftjgwkoldjmjgfbptqlwfsbdfpvpfqpgqjufpwlqfaqfbhplvwkulj`fpjwfpnlmwktkfqfavjogtkj`kfbqwkelqvnwkqffpslqwsbqwz@oj`holtfqojufp`obppobzfqfmwqzpwlqzvpbdfplvmg`lvqwzlvq#ajqwkslsvswzsfpbssozJnbdfafjmdvssfqmlwfpfufqzpkltpnfbmpf{wqbnbw`kwqb`hhmltmfbqozafdbmpvsfqsbsfqmlqwkofbqmdjufmmbnfgfmgfgWfqnpsbqwpDqlvsaqbmgvpjmdtlnbmebopfqfbgzbvgjlwbhfptkjof-`ln,ojufg`bpfpgbjoz`kjogdqfbwivgdfwklpfvmjwpmfufqaqlbg`lbpw`lufqbssofejofp`z`ofp`fmfsobmp`oj`htqjwfrvffmsjf`ffnbjoeqbnflogfqsklwlojnjw`b`kf`jujop`boffmwfqwkfnfwkfqfwlv`kalvmgqlzbobphfgtklofpjm`fpwl`h#mbnfebjwkkfbqwfnswzleefqp`lsfltmfgnjdkwboavnwkjmhaollgbqqbznbilqwqvpw`bmlmvmjlm`lvmwubojgpwlmfPwzofOldjmkbsszl``vqofew9eqfpkrvjwfejonpdqbgfmffgpvqabmejdkwabpjpklufqbvwl8qlvwf-kwnonj{fgejmboZlvq#pojgfwlsj`aqltmbolmfgqbtmpsojwqfb`kQjdkwgbwfpnbq`krvlwfdllgpOjmhpglvawbpzm`wkvnaboolt`kjfezlvwkmlufo23s{8pfqufvmwjokbmgp@kf`hPsb`frvfqzibnfpfrvbowtj`f3/333Pwbqwsbmfoplmdpqlvmgfjdkwpkjewtlqwkslpwpofbgptffhpbuljgwkfpfnjofpsobmfpnbqwboskbsobmwnbqhpqbwfpsobzp`objnpbofpwf{wppwbqptqlmd?,k0=wkjmd-lqd,nvowjkfbqgSltfqpwbmgwlhfmplojg+wkjpaqjmdpkjsppwbeewqjfg`boopevoozeb`wpbdfmwWkjp#,,..=bgnjmfdzswFufmw26s{8Fnbjowqvf!`qlpppsfmwaoldpal{!=mlwfgofbuf`kjmbpjyfpdvfpw?,k7=qlalwkfbuzwqvf/pfufmdqbmg`qjnfpjdmpbtbqfgbm`fskbpf=?"..fm\\VP% 0:8133s{\\mbnfobwjmfmilzbib{-bwjlmpnjwkV-P-#klogpsfwfqjmgjbmbu!=`kbjmp`lqf`lnfpgljmdsqjlqPkbqf2::3pqlnbmojpwpibsbmeboopwqjboltmfqbdqff?,k1=bavpfbofqwlsfqb!.,,T`bqgpkjoopwfbnpSklwlwqvwk`ofbm-sks<pbjmwnfwboolvjpnfbmwsqlleaqjfeqlt!=dfmqfwqv`hollhpUbovfEqbnf-mfw,..=\t?wqz#x\tubq#nbhfp`lpwpsobjmbgvowrvfpwwqbjmobalqkfosp`bvpfnbdj`nlwlqwkfjq163s{ofbpwpwfsp@lvmw`lvogdobpppjgfpevmgpklwfobtbqgnlvwknlufpsbqjpdjufpgvw`kwf{bpeqvjwmvoo/\x7f\x7fX^8wls!=\t?"..SLPW!l`fbm?aq,=eollqpsfbhgfswk#pjyfabmhp`bw`k`kbqw13s{8bojdmgfboptlvog63s{8vqo>!sbqhpnlvpfNlpw#---?,bnlmdaqbjmalgz#mlmf8abpfg`bqqzgqbewqfefqsbdf\\klnf-nfwfqgfobzgqfbnsqlufiljmw?,wq=gqvdp?"..#bsqjojgfboboofmf{b`welqwk`lgfpoldj`Ujft#pffnpaobmhslqwp#+133pbufg\\ojmhdlbopdqbmwdqffhklnfpqjmdpqbwfg03s{8tklpfsbqpf+*8!#Aol`hojmv{ilmfpsj{fo$*8!=*8je+.ofewgbujgklqpfEl`vpqbjpfal{fpWqb`hfnfmw?,fn=abq!=-pq`>wltfqbow>!`baofkfmqz17s{8pfwvsjwbozpkbqsnjmlqwbpwftbmwpwkjp-qfpfwtkffodjqop,`pp,233&8`ovappwveeajaofulwfp#2333hlqfb~*8\x0e\tabmgprvfvf>#x~8;3s{8`hjmdx\x0e\t\n\nbkfbg`ol`hjqjpkojhf#qbwjlpwbwpElqn!zbkll*X3^8Balvwejmgp?,k2=gfavdwbphpVQO#>`foop~*+*821s{8sqjnfwfoopwvqmp3{533-isd!psbjmafb`kwb{fpnj`qlbmdfo..=?,djewppwfuf.ojmhalgz-~*8\t\nnlvmw#+2::EBR?,qldfqeqbmh@obpp1;s{8effgp?k2=?p`lwwwfpwp11s{8gqjmh*#\x7f\x7f#oftjppkboo 30:8#elq#olufgtbpwf33s{8ib9\x0fnpjnlm?elmwqfsoznffwpvmwfq`kfbswjdkwAqbmg*#">#gqfpp`ojspqllnplmhfznlajonbjm-Mbnf#sobwfevmmzwqffp`ln,!2-isdtnlgfsbqbnPWBQWofew#jggfm/#132*8\t~\telqn-ujqvp`kbjqwqbmptlqpwSbdfpjwjlmsbw`k?"..\tl.`b`ejqnpwlvqp/333#bpjbmj((*xbglaf$*X3^jg>23alwk8nfmv#-1-nj-smd!hfujm`lb`k@kjogaqv`f1-isdVQO*(-isd\x7fpvjwfpoj`fkbqqz213!#ptffwwq=\x0e\tmbnf>gjfdlsbdf#ptjpp..=\t\t eee8!=Old-`ln!wqfbwpkffw*#%%#27s{8poffsmwfmwejofgib9\x0fojg>!`Mbnf!tlqpfpklwp.al{.gfowb\t%ow8afbqp97;Y?gbwb.qvqbo?,b=#psfmgabhfqpklsp>#!!8sks!=`wjlm20s{8aqjbmkfoolpjyf>l>&1E#iljmnbzaf?jnd#jnd!=/#eipjnd!#!*X3^NWlsAWzsf!mftozGbmph`yf`kwqbjohmltp?,k6=ebr!=yk.`m23*8\t.2!*8wzsf>aovfpwqvozgbujp-ip$8=\x0e\t?"pwffo#zlv#k1=\x0e\telqn#ifpvp233&#nfmv-\x0e\t\n\x0e\ttbofpqjphpvnfmwggjmda.ojhwfb`kdje!#ufdbpgbmphffpwjpkrjspvlnjplaqfgfpgffmwqfwlglpsvfgfb/]lpfpw/Mwjfmfkbpwblwqlpsbqwfglmgfmvfulkb`fqelqnbnjpnlnfilqnvmglbrv/Ag/Abpp/_olbzvgbef`kbwlgbpwbmwlnfmlpgbwlplwqbppjwjlnv`klbklqbovdbqnbzlqfpwlpklqbpwfmfqbmwfpelwlpfpwbpsb/Apmvfubpbovgelqlpnfgjlrvjfmnfpfpslgfq`kjofpfq/Muf`fpgf`jqilp/Efpwbqufmwbdqvslkf`klfoolpwfmdlbnjdl`lpbpmjufodfmwfnjpnbbjqfpivojlwfnbpkb`jbebulqivmjlojaqfsvmwlavfmlbvwlqbaqjoavfmbwf{wlnbqylpbafqojpwbovfdl`/_nlfmfqlivfdlsfq/Vkbafqfpwlzmvm`bnvifqubolqevfqbojaqldvpwbjdvboulwlp`bplpdv/Absvfglplnlpbujplvpwfggfafmml`kfavp`bebowbfvqlppfqjfgj`kl`vqpl`obuf`bpbpof/_msobylobqdllaqbpujpwbbslzlivmwlwqbwbujpwl`qfbq`bnslkfnlp`jm`l`bqdlsjplplqgfmkb`fm/Mqfbgjp`lsfgql`fq`bsvfgbsbsfonfmlq/Vwjo`obqlilqdf`boofslmfqwbqgfmbgjfnbq`bpjdvffoobppjdol`l`kfnlwlpnbgqf`obpfqfpwlmj/]lrvfgbsbpbqabm`lkjilpujbifsbaol/Epwfujfmfqfjmlgfibqelmgl`bmbomlqwfofwqb`bvpbwlnbqnbmlpovmfpbvwlpujoobufmglsfpbqwjslpwfmdbnbq`loofubsbgqfvmjglubnlpylmbpbnalpabmgbnbqjbbavplnv`kbpvajqqjlibujujqdqbgl`kj`bboo/Ailufmgj`kbfpwbmwbofppbojqpvfolsfplpejmfpoobnbavp`l/Epwboofdbmfdqlsobybkvnlqsbdbqivmwbglaofjpobpalopbab/]lkbaobov`kb/mqfbgj`fmivdbqmlwbpuboofboo/M`bqdbglolqbabilfpw/Edvpwlnfmwfnbqjlejqnb`lpwlej`kbsobwbkldbqbqwfpofzfpbrvfonvpflabpfpsl`lpnjwbg`jfol`kj`lnjfgldbmbqpbmwlfwbsbgfafpsobzbqfgfppjfwf`lqwf`lqfbgvgbpgfpflujfilgfpfbbdvbp%rvlw8glnbjm`lnnlmpwbwvpfufmwpnbpwfqpzpwfnb`wjlmabmmfqqfnlufp`qloovsgbwfdolabonfgjvnejowfqmvnafq`kbmdfqfpvowsvaoj`p`qffm`kllpfmlqnbowqbufojppvfpplvq`fwbqdfwpsqjmdnlgvofnlajofptjw`ksklwlpalqgfqqfdjlmjwpfoepl`jbob`wjuf`lovnmqf`lqgelooltwjwof=fjwkfqofmdwkebnjozeqjfmgobzlvwbvwklq`qfbwfqfujftpvnnfqpfqufqsobzfgsobzfqf{sbmgsloj`zelqnbwglvaofsljmwppfqjfpsfqplmojujmdgfpjdmnlmwkpelq`fpvmjrvftfjdkwsflsoffmfqdzmbwvqfpfbq`kejdvqfkbujmd`vpwlnleepfwofwwfqtjmgltpvanjwqfmgfqdqlvspvsolbgkfbowknfwklgujgflpp`klloevwvqfpkbgltgfabwfubovfpLaif`wlwkfqpqjdkwpofbdvf`kqlnfpjnsofmlwj`fpkbqfgfmgjmdpfbplmqfslqwlmojmfprvbqfavwwlmjnbdfpfmbaofnlujmdobwfpwtjmwfqEqbm`fsfqjlgpwqlmdqfsfbwOlmglmgfwbjoelqnfggfnbmgpf`vqfsbppfgwlddofsob`fpgfuj`fpwbwj``jwjfppwqfbnzfooltbwwb`hpwqffweojdkwkjggfmjmel!=lsfmfgvpfevouboofz`bvpfpofbgfqpf`qfwpf`lmggbnbdfpslqwpf{`fswqbwjmdpjdmfgwkjmdpfeef`wejfogppwbwfpleej`fujpvbofgjwlqulovnfQfslqwnvpfvnnlujfpsbqfmwb``fppnlpwoznlwkfq!#jg>!nbqhfwdqlvmg`kbm`fpvqufzafelqfpznalonlnfmwpsff`knlwjlmjmpjgfnbwwfq@fmwfqlaif`wf{jpwpnjggofFvqlsfdqltwkofdb`znbmmfqfmlvdk`bqffqbmptfqlqjdjmslqwbo`ojfmwpfof`wqbmgln`olpfgwlsj`p`lnjmdebwkfqlswjlmpjnsozqbjpfgfp`bsf`klpfm`kvq`kgfejmfqfbplm`lqmfqlvwsvwnfnlqzjeqbnfsloj`fnlgfopMvnafqgvqjmdleefqppwzofphjoofgojpwfg`boofgpjoufqnbqdjmgfofwfafwwfqaqltpfojnjwpDolabopjmdoftjgdfw`fmwfqavgdfwmltqbs`qfgjw`objnpfmdjmfpbefwz`klj`fpsjqjw.pwzofpsqfbgnbhjmdmffgfgqvppjbsofbpff{wfmwP`qjswaqlhfmbooltp`kbqdfgjujgfeb`wlqnfnafq.abpfgwkflqz`lmejdbqlvmgtlqhfgkfosfg@kvq`kjnsb`wpklvogbotbzpoldl!#alwwlnojpw!=*xubq#sqfej{lqbmdfKfbgfq-svpk+`lvsofdbqgfmaqjgdfobvm`kQfujftwbhjmdujpjlmojwwofgbwjmdAvwwlmafbvwzwkfnfpelqdlwPfbq`kbm`klqbonlpwolbgfg@kbmdfqfwvqmpwqjmdqfolbgNlajofjm`lnfpvssozPlvq`flqgfqpujftfg%maps8`lvqpfBalvw#jpobmg?kwno#`llhjfmbnf>!bnbylmnlgfqmbguj`fjm?,b=9#Wkf#gjboldklvpfpAFDJM#Nf{j`lpwbqwp`fmwqfkfjdkwbggjmdJpobmgbppfwpFnsjqfP`kllofeelqwgjqf`wmfbqoznbmvboPfof`w-\t\tLmfiljmfgnfmv!=SkjojsbtbqgpkbmgofjnslqwLeej`fqfdbqgphjoopmbwjlmPslqwpgfdqfftffhoz#+f-d-afkjmggl`wlqolddfgvmjwfg?,a=?,afdjmpsobmwpbppjpwbqwjpwjppvfg033s{\x7f`bmbgbbdfm`zp`kfnfqfnbjmAqbyjopbnsofoldl!=afzlmg.p`bofb``fswpfqufgnbqjmfEllwfq`bnfqb?,k2=\t\\elqn!ofbufppwqfpp!#,=\x0e\t-dje!#lmolbgolbgfqL{elqgpjpwfqpvqujuojpwfmefnbofGfpjdmpjyf>!bssfbowf{w!=ofufopwkbmhpkjdkfqelq`fgbmjnbobmzlmfBeqj`bbdqffgqf`fmwSflsof?aq#,=tlmgfqsqj`fpwvqmfg\x7f\x7f#x~8nbjm!=jmojmfpvmgbztqbs!=ebjofg`fmpvpnjmvwfafb`lmrvlwfp263s{\x7ffpwbwfqfnlwffnbjo!ojmhfgqjdkw8pjdmboelqnbo2-kwnopjdmvssqjm`feolbw9-smd!#elqvn-B``fppsbsfqpplvmgpf{wfmgKfjdkwpojgfqVWE.;!%bns8#Afelqf-#TjwkpwvgjlltmfqpnbmbdfsqlejwiRvfqzbmmvbosbqbnpalvdkwebnlvpdlldofolmdfqj((*#xjpqbfopbzjmdgf`jgfklnf!=kfbgfqfmpvqfaqbm`ksjf`fpaol`h8pwbwfgwls!=?qb`jmdqfpjyf..%dw8sb`jwzpf{vboavqfbv-isd!#23/333lawbjmwjwofpbnlvmw/#Jm`-`lnfgznfmv!#ozqj`pwlgbz-jmgffg`lvmwz\\oldl-EbnjozollhfgNbqhfwopf#jeSobzfqwvqhfz*8ubq#elqfpwdjujmdfqqlqpGlnbjm~fopfxjmpfqwAold?,ellwfqoldjm-ebpwfqbdfmwp?algz#23s{#3sqbdnbeqjgbzivmjlqgloobqsob`fg`lufqpsovdjm6/333#sbdf!=alpwlm-wfpw+bubwbqwfpwfg\\`lvmwelqvnpp`kfnbjmgf{/ejoofgpkbqfpqfbgfqbofqw+bssfbqPvanjwojmf!=algz!=\t)#WkfWklvdkpffjmdifqpfzMftp?,ufqjezf{sfqwjmivqztjgwk>@llhjfPWBQW#b`qlpp\\jnbdfwkqfbgmbwjufsl`hfwal{!=\tPzpwfn#Gbujg`bm`fqwbaofpsqlufgBsqjo#qfboozgqjufqjwfn!=nlqf!=albqgp`lolqp`bnsvpejqpw#\x7f\x7f#X^8nfgjb-dvjwbqejmjpktjgwk9pkltfgLwkfq#-sks!#bppvnfobzfqptjoplmpwlqfpqfojfeptfgfm@vpwlnfbpjoz#zlvq#Pwqjmd\t\tTkjowbzolq`ofbq9qfplqweqfm`kwklvdk!*#(#!?algz=avzjmdaqbmgpNfnafqmbnf!=lssjmdpf`wlq6s{8!=upsb`fslpwfqnbilq#`leeffnbqwjmnbwvqfkbssfm?,mbu=hbmpbpojmh!=Jnbdfp>ebopftkjof#kpsb`f3%bns8#\t\tJm##sltfqSlophj.`lolqilqgbmAlwwlnPwbqw#.`lvmw1-kwnomftp!=32-isdLmojmf.qjdkwnjoofqpfmjlqJPAM#33/333#dvjgfpubovf*f`wjlmqfsbjq-{no!##qjdkwp-kwno.aol`hqfdF{s9klufqtjwkjmujqdjmsklmfp?,wq=\x0evpjmd#\t\nubq#=$*8\t\n?,wg=\t?,wq=\tabkbpbaqbpjodbofdlnbdzbqslophjpqsphj4]4C5d\bTA\nzk\vBl\bQ\x7f\vUm\x05Gx\bSM\nmC\bTA\twQ\nd}\bW@\bTl\bTF\ti@\tcT\vBM\v|j\x04BV\tqw\tcC\bWI\npa\tfM\n{Z\x05{X\bTF\bVV\bVK\t\x7fm\x04kF\t[]\bPm\bTv\nsI\vpg\t[I\bQp\x04mx\v_W\n^M\npe\vQ}\vGu\nel\npe\x04Ch\x04BV\bTA\tSo\nzk\vGL\vxD\nd[\x05Jz\x05MY\bQp\x04li\nfl\npC\x05{B\x05Nt\vwT\ti_\bTg\x04QQ\n|p\vXN\bQS\vxD\x04QC\bWZ\tpD\vVS\bTW\x05Nt\x04Yh\nzu\x04Kj\x05N}\twr\tHa\n_D\tj`\vQ}\vWp\nxZ\x04{c\tji\tBU\nbD\x04a|\tTn\tpV\nZd\nmC\vEV\x05{X\tc}\tTo\bWl\bUd\tIQ\tcg\vxs\nXW\twR\vek\tc}\t]y\tJn\nrp\neg\npV\nz\\\x05{W\npl\nz\\\nzU\tPc\t`{\bV@\nc|\bRw\ti_\bVb\nwX\tHv\x04Su\bTF\v_W\vWs\vsI\x05m\x7f\nTT\ndc\tUS\t}f\tiZ\bWz\tc}\x04MD\tBe\tiD\v@@\bTl\bPv\t}t\x04Sw\x04M`\vnU\tkW\ved\nqo\vxY\tA|\bTz\vy`\x04BR\x04BM\tia\x04XU\nyu\x04n^\tfL\tiI\nXW\tfD\bWz\bW@\tyj\t\x7fm\tav\tBN\vb\\\tpD\bTf\nY[\tJn\bQy\t[^\vWc\vyu\x04Dl\x04CJ\vWj\vHR\t`V\vuW\tQy\np@\vGu\x05pl\x04Jm\bW[\nLP\nxC\n`m\twQ\x05ui\x05\x7fR\nbI\twQ\tBZ\tWV\x04BR\npg\tcg\x05ti\x04CW\n_y\tRg\bQa\vQB\vWc\nYb\x05le\ngE\x04Su\nL[\tQ\x7f\tea\tdj\v]W\nb~\x04M`\twL\bTV\bVH\nt\x7f\npl\t|b\x05s_\bU|\bTa\x04oQ\x05lv\x04Sk\x04M`\bTv\vK}\nfl\tcC\x04oQ\x04BR\tHk\t|d\bQp\tHK\tBZ\vHR\bPv\vLx\vEZ\bT\x7f\bTv\tiD\x05oD\x05MU\vwB\x04Su\x05k`\x04St\ntC\tPl\tKg\noi\tjY\vxY\x04h}\nzk\bWZ\t\x7fm\ve`\tTB\tfE\nzk\t`z\x04Yh\nV|\tHK\tAJ\tAJ\bUL\tp\\\tql\nYc\x04Kd\nfy\x04Yh\t[I\vDg\x04Jm\n]n\nlb\bUd\n{Z\tlu\tfs\x04oQ\bTW\x04Jm\vwB\tea\x04Yh\x04BC\tsb\tTn\nzU\n_y\vxY\tQ]\ngw\x04mt\tO\\\ntb\bWW\bQy\tmI\tV[\ny\\\naB\vRb\twQ\n]Q\x04QJ\bWg\vWa\bQj\ntC\bVH\nYm\vxs\bVK\nel\bWI\vxY\x04Cq\ntR\vHV\bTl\bVw\tay\bQa\bVV\t}t\tdj\nr|\tp\\\twR\n{i\nTT\t[I\ti[\tAJ\vxs\v_W\td{\vQ}\tcg\tTz\tA|\tCj\vLm\x05N}\x05m\x7f\nbK\tdZ\tp\\\t`V\tsV\np@\tiD\twQ\vQ}\bTf\x05ka\x04Jm\v@@\bV`\tzp\n@N\x04Sw\tiI\tcg\noi\x04Su\bVw\x04lo\x04Cy\tc}\vb\\\tsU\x04BA\bWI\bTf\nxS\tVp\nd|\bTV\vbC\tNo\x05Ju\nTC\t|`\n{Z\tD]\bU|\tc}\x05lm\bTl\tBv\tPl\tc}\bQp\t\x7fm\nLk\tkj\n@N\x04Sb\x04KO\tj_\tp\\\nzU\bTl\bTg\bWI\tcf\x04XO\bWW\ndz\x04li\tBN\nd[\bWO\x04MD\vKC\tdj\tI_\bVV\ny\\\vLm\x05xl\txB\tkV\vb\\\vJW\vVS\tVx\vxD\td{\x04MD\bTa\t|`\vPz\x04R}\vWs\x04BM\nsI\x04CN\bTa\x04Jm\npe\ti_\npV\nrh\tRd\tHv\n~A\nxR\vWh\vWk\nxS\vAz\vwX\nbI\x04oQ\tfw\nqI\nV|\nun\x05z\x7f\vpg\td\\\voA\x05{D\ti_\x05xB\bT\x7f\t`V\x05qr\tTT\x04g]\x04CA\vuR\tVJ\tT`\npw\vRb\tI_\nCx\x04Ro\vsI\x04Cj\x04Kh\tBv\tWV\x04BB\x05oD\x05{D\nhc\x04Km\v^R\tQE\n{I\np@\nc|\x05Gt\tc}\x04Dl\nzU\x05qN\tsV\x05k}\tHh\v|j\nqo\x05u|\tQ]\vek\x05\x7fZ\x04M`\x04St\npe\tdj\bVG\veE\t\x7fm\vWc\x04|I\n[W\tfL\bT\x7f\tBZ\x04Su\vKa\x04Cq\x05Nt\x04Y[\nqI\bTv\tfM\ti@\t}f\x04B\\\tQy\vBl\bWg\x04XD\x05kc\vx[\bVV\tQ]\t\x7fa\tPy\vxD\nfI\t}f\x05oD\tdj\tSG\x05ls\t~D\x04CN\n{Z\t\\v\n_D\nhc\vx_\x04C[\tAJ\nLM\tVx\x04CI\tbj\tc^\tcF\ntC\x04Sx\twr\x04XA\bU\\\t|a\vK\\\bTV\bVj\nd|\tfs\x04CX\ntb\bRw\tVx\tAE\tA|\bT\x7f\x05Nt\vDg\tVc\bTl\x04d@\npo\t\x7fM\tcF\npe\tiZ\tBo\bSq\nfH\x04l`\bTx\bWf\tHE\vF{\tcO\tfD\nlm\vfZ\nlm\veU\tdG\x04BH\bTV\tSi\x05MW\nwX\nz\\\t\\c\x04CX\nd}\tl}\bQp\bTV\tF~\bQ\x7f\t`i\ng@\x05nO\bUd\bTl\nL[\twQ\tji\ntC\t|J\nLU\naB\vxY\x04Kj\tAJ\x05uN\ti[\npe\x04Sk\vDg\vx]\bVb\bVV\nea\tkV\nqI\bTa\x04Sk\nAO\tpD\ntb\nts\nyi\bVg\ti_\v_W\nLk\x05Nt\tyj\tfM\x04R\x7f\tiI\bTl\vwX\tsV\vMl\nyu\tAJ\bVj\x04KO\tWV\vA}\vW\x7f\nrp\tiD\v|o\x05lv\vsI\x04BM\td~\tCU\bVb\x04eV\npC\vwT\tj`\tc}\vxs\vps\vvh\tWV\vGg\vAe\vVK\v]W\trg\vWc\x05F`\tBr\vb\\\tdZ\bQp\nqI\x04kF\nLk\vAR\bWI\bTg\tbs\tdw\n{L\n_y\tiZ\bTA\tlg\bVV\bTl\tdk\n`k\ta{\ti_\x05{A\x05wj\twN\v@@\bTe\ti_\n_D\twL\nAH\viK\vek\n[]\tp_\tyj\bTv\tUS\t[r\n{I\nps\x05Gt\vVK\npl\x04S}\vWP\t|d\x04MD\vHV\bT\x7f\x04R}\x04M`\bTV\bVH\x05lv\x04Ch\bW[\x04Ke\tR{\v^R\tab\tBZ\tVA\tB`\nd|\nhs\x04Ke\tBe\x04Oi\tR{\td\\\x05nB\bWZ\tdZ\tVJ\x05Os\t\x7fm\x04uQ\vhZ\x04Q@\x04QQ\nfI\bW[\x04B\\\x04li\nzU\nMd\x04M`\nxS\bVV\n\\}\vxD\t\x7fm\bTp\x04IS\nc|\tkV\x05i~\tV{\vhZ\t|b\bWt\n@R\voA\vnU\bWI\tea\tB`\tiD\tc}\tTz\x04BR\vQB\x05Nj\tCP\t[I\bTv\t`W\x05uN\vpg\vpg\vWc\tiT\tbs\twL\tU_\tc\\\t|h\vKa\tNr\tfL\nq|\nzu\nz\\\tNr\bUg\t|b\x04m`\bTv\nyd\nrp\bWf\tUX\x04BV\nzk\nd}\twQ\t}f\x04Ce\ved\bTW\bSB\nxU\tcn\bTb\ne\x7f\ta\\\tSG\bU|\npV\nN\\\x04Kn\vnU\tAt\tpD\v^R\vIr\x04b[\tR{\tdE\vxD\vWK\vWA\bQL\bW@\x04Su\bUd\nDM\tPc\x04CA\x04Dl\x04oQ\tHs\x05wi\x04ub\n\x7fa\bQp\x05Ob\nLP\bTl\x04Y[\vK}\tAJ\bQ\x7f\x04n^\vsA\bSM\nqM\bWZ\n^W\vz{\x04S|\tfD\bVK\bTv\bPv\x04BB\tCP\x04dF\tid\vxs\x04mx\vws\tcC\ntC\tyc\x05M`\vW\x7f\nrh\bQp\vxD\x04\\o\nsI\x04_k\nzu\x04kF\tfD\x04Xs\x04XO\tjp\bTv\x04BS\x05{B\tBr\nzQ\nbI\tc{\x04BD\x04BV\x05nO\bTF\tca\x05Jd\tfL\tPV\tI_\nlK\x04`o\twX\npa\tgu\bP}\x05{^\bWf\n{I\tBN\npa\x04Kl\vpg\tcn\tfL\vvh\x04Cq\bTl\vnU\bSq\x04Cm\twR\bUJ\npe\nyd\nYg\x04Cy\vKW\tfD\nea\x04oQ\tj_\tBv\x04nM\vID\bTa\nzA\x05pl\n]n\bTa\tR{\tfr\n_y\bUg\x05{X\x05kk\vxD\x04|I\x05xl\nfy\x04Ce\vwB\nLk\vd]\noi\n}h\tQ]\npe\bVw\x04Hk\x04OQ\nzk\tAJ\npV\bPv\ny\\\tA{\x04Oi\bSB\x04XA\veE\tjp\nq}\tiD\x05qN\v^R\t\x7fm\tiZ\tBr\bVg\noi\n\\X\tU_\nc|\vHV\bTf\tTn\x04\\N\x04\\N\nuB\x05lv\nyu\tTd\bTf\bPL\v]W\tdG\nA`\nw^\ngI\npe\tdw\nz\\\x05ia\bWZ\tcF\x04Jm\n{Z\bWO\x04_k\x04Df\x04RR\td\\\bVV\vxs\x04BN\x05ti\x04lm\tTd\t]y\vHV\tSo\v|j\x04XX\tA|\vZ^\vGu\bTW\x05M`\x04kF\vhZ\vVK\tdG\vBl\tay\nxU\x05qE\x05nO\bVw\nqI\x04CX\ne\x7f\tPl\bWO\vLm\tdL\x05uH\x04Cm\tdT\x04fn\vwB\x05ka\vnU\n@M\nyT\tHv\t\\}\x04Kh\td~\x04Yh\x05k}\neR\td\\\bWI\t|b\tHK\tiD\bTW\x05MY\npl\bQ_\twr\vAx\tHE\bTg\bSq\x05vp\vb\\\bWO\nOl\nsI\nfy\vID\t\\c\n{Z\n^~\npe\nAO\tTT\vxv\x04k_\bWO\v|j\vwB\tQy\ti@\tPl\tHa\tdZ\x05k}\x04ra\tUT\vJc\ved\np@\tQN\nd|\tkj\tHk\x04M`\noi\twr\td\\\nlq\no_\nlb\nL[\tac\x04BB\x04BH\x04Cm\npl\tIQ\bVK\vxs\n`e\viK\npa\x04Oi\tUS\bTp\tfD\nPG\x05kk\x04XA\nz\\\neg\vWh\twR\x05qN\nqS\tcn\x04lo\nxS\n^W\tBU\nt\x7f\tHE\tp\\\tfF\tfw\bVV\bW@\tak\vVK\x05ls\tVJ\bVV\veE\x04\\o\nyX\nYm\x04M`\x05lL\nd|\nzk\tA{\x05sE\twQ\x04XT\nt\x7f\tPl\t]y\vwT\x05{p\x04MD\vb\\\tQ]\x04Kj\tJn\nAH\vRb\tBU\tHK\t\\c\nfI\x05m\x7f\nqM\n@R\tSo\noi\x04BT\tHv\n_y\x04Kh\tBZ\t]i\bUJ\tV{\x04Sr\nbI\vGg\ta_\bTR\nfI\nfl\t[K\tII\x04S|\vuW\tiI\bWI\nqI\v|j\x04BV\bVg\bWZ\x04kF\vx]\bTA\tab\tfr\ti@\tJd\tJd\vps\nAO\bTa\x05xu\tiD\nzk\t|d\t|`\bW[\tlP\tdG\bVV\vw}\vqO\ti[\bQ\x7f\bTz\vVF\twN\x05ts\tdw\bTv\neS\ngi\tNr\x05yS\npe\bVV\bSq\n`m\tyj\tBZ\vWX\bSB\tc\\\nUR\t[J\tc_\x04nM\bWQ\vAx\nMd\tBr\x05ui\vxY\bSM\vWc\v|j\vxs\t}Q\tBO\bPL\bWW\tfM\nAO\tPc\veU\x04e^\bTg\nqI\tac\bPv\tcF\x04oQ\tQ\x7f\vhZ\x05ka\nz\\\tiK\tBU\n`k\tCP\x04S|\x04M`\n{I\tS{\x04_O\tBZ\x04Zi\x04Sk\tps\tp\\\nYu\n]s\nxC\bWt\nbD\tkV\vGu\x05yS\nqA\t[r\neK\x04M`\tdZ\x05lL\bUg\bTl\nbD\tUS\vb\\\tpV\ncc\x04S\\\tct\t`z\bPL\vWs\nA`\neg\bSq\x05uE\x04CR\vDg\t`W\vz{\vWc\x04Sk\x04Sk\tbW\bUg\tea\nxZ\tiI\tUX\tVJ\nqn\tS{\vRb\bTQ\npl\x05Gt\vuW\x05uj\npF\nqI\tfL\t[I\tia\x04XO\nyu\vDg\ved\tq{\x04VG\bQ\x7f\x05ka\tVj\tkV\txB\nd|\np@\tQN\tPc\tps\x04]j\tkV\toU\bTp\nzU\x05nB\vB]\ta{\bV@\n]n\x04m`\tcz\tR{\x04m`\bQa\vwT\bSM\x05MY\x05qN\tdj\x05~s\vQ}\x05MY\vMB\tBv\twR\bRg\vQ}\tql\vKC\nrm\x05xu\x04CC\vwB\vvh\tBq\x04Xq\npV\ti_\x05Ob\x05uE\nbd\nqo\v{i\nC~\tBL\veE\x05uH\bVj\x04Ey\x04Gz\vzR\v{i\tcf\n{Z\n]n\x04XA\vGu\vnU\thS\vGI\nCc\tHE\bTA\tHB\x04BH\x04Cj\nCc\bTF\tHE\nXI\tA{\bQ\x7f\tc\\\vmO\vWX\nfH\np@\x05MY\bTF\nlK\tBt\nzU\tTT\x04Km\vwT\npV\ndt\vyI\tVx\tQ\x7f\tRg\tTd\nzU\bRS\nLM\twA\x04nM\tTn\ndS\t]g\nLc\vwB\t}t\t[I\tCP\x04kX\vFm\vhZ\x05m\x7f\ti[\np@\vQ}\vW\x7f\t|d\nMO\nMd\tf_\tfD\tcJ\tHz\vRb\tio\tPy\x04Y[\nxU\tct\v@@\tww\bPv\x04BM\x04FF\ntb\x05v|\vKm\tBq\tBq\x04Kh\x04`o\nZd\x04XU\ti]\t|`\tSt\x04B\\\bQ\x7f\v_W\tTJ\nqI\t|a\tA{\vuP\x04MD\tPl\nxR\tfL\vws\tc{\td\\\bV`\neg\tHK\x05kc\nd|\bVV\ny\\\x05kc\ti]\bVG\t`V\tss\tI_\tAE\tbs\tdu\nel\tpD\vW\x7f\nqs\x05lv\bSM\x04Zi\vVK\x05ia\vQB\tQ\x7f\n{Z\bPt\vKl\nlK\nhs\ndS\bVK\x05mf\nd^\tkV\tcO\nc|\bVH\t\\]\bTv\bSq\tmI\vDg\tVJ\tcn\ny\\\bVg\bTv\nyX\bTF\t]]\bTp\noi\nhs\veU\nBf\tdj\x05Mr\n|p\t\\g\t]r\bVb\x05{D\nd[\x04XN\tfM\tO\\\x05s_\tcf\tiZ\x04XN\vWc\tqv\n`m\tU^\x05oD\nd|\vGg\tdE\vwf\x04lo\x04u}\nd|\x05oQ\t`i\x04Oi\vxD\ndZ\nCx\x04Yw\nzk\ntb\ngw\tyj\tB`\nyX\vps\ntC\vpP\vqw\bPu\bPX\tDm\npw\x05Nj\tss\taG\vxs\bPt\noL\x04Gz\tOk\ti@\ti]\x04eC\tIQ\tii\tdj\v@J\t|d\x05uh\bWZ\veU\vnU\bTa\tcC\x04g]\nzk\x04Yh\bVK\nLU\np@\ntb\ntR\tCj\vNP\ti@\bP{\n\\}\n{c\nwX\tfL\bVG\tc{\t|`\tAJ\t|C\tfD\x05ln\t|d\tbs\nqI\x05{B\vAx\np@\nzk\vRb\x05Os\vWS\x04e^\vD_\tBv\vWd\bVb\vxs\veE\bRw\n]n\n|p\vg|\tfw\x05kc\bTI\x05ka\n\\T\x04Sp\tju\vps\npe\x05u|\vGr\bVe\tCU\x04]M\x04XU\vxD\bTa\tIQ\vWq\tCU\tam\tdj\bSo\x04Sw\vnU\x04Ch\tQ]\x05s_\bPt\tfS\bTa\t\\}\n@O\x04Yc\tUZ\bTx\npe\vnU\nzU\t|}\tiD\nz\\\bSM\vxD\x04BR\nzQ\tQN\x04]M\x04Yh\nLP\vFm\vLX\x05vc\vql\x05ka\tHK\bVb\ntC\nCy\bTv\nuV\x04oQ\t`z\t[I\tB`\vRb\tyj\tsb\vWs\bTl\tkV\ved\ne\x7f\x05lL\vxN\t\x7fm\nJn\tjY\vxD\bVb\bSq\vyu\twL\vXL\bTA\tpg\tAt\tnD\x04XX\twR\npl\nhw\x05yS\nps\tcO\bW[\v|j\x04XN\tsV\tp\\\tBe\nb~\nAJ\n]e\x05k`\x05qN\tdw\tWV\tHE\vEV\x05Jz\tid\tB`\tzh\x05E]\tfD\bTg\x05qN\bTa\tja\x04Cv\bSM\nhc\bUe\x05t_\tie\x04g]\twQ\nPn\bVB\tjw\bVg\vbE\tBZ\vRH\bP{\tjp\n\\}\ta_\tcC\t|a\vD]\tBZ\ti[\tfD\vxW\no_\td\\\n_D\ntb\t\\c\tAJ\nlK\x04oQ\x04lo\vLx\vM@\bWZ\x04Kn\vpg\nTi\nIv\n|r\v@}\x05Jz\x05Lm\x05Wh\x05k}\x05ln\vxD\n]s\x04gc\vps\tBr\bTW\vBM\x05tZ\nBY\x04DW\tjf\vSW\x04C}\nqo\tdE\tmv\tIQ\bPP\bUb\x05lv\x04BC\nzQ\t[I\vgl\nig\bUs\x04BT\vbC\bSq\tsU\tiW\nJn\tSY\tHK\trg\npV\vID\v|j\x04KO\t`S\t|a`vbmglfmujbqnbgqjgavp`bqjmj`jlwjfnslslqrvf`vfmwbfpwbglsvfgfmivfdlp`lmwqbfpw/Mmmlnaqfwjfmfmsfqejonbmfqbbnjdlp`jvgbg`fmwqlbvmrvfsvfgfpgfmwqlsqjnfqsqf`jlpfd/Vmavfmlpuloufqsvmwlppfnbmbkba/Abbdlpwlmvfulpvmjglp`bqolpfrvjslmj/]lpnv`klpbodvmb`lqqfljnbdfmsbqwjqbqqjabnbq/Abklnaqffnsoflufqgbg`bnajlnv`kbpevfqlmsbpbglo/Amfbsbqf`fmvfubp`vqplpfpwbabrvjfqlojaqlp`vbmwlb``fplnjdvfoubqjlp`vbwqlwjfmfpdqvslppfq/Mmfvqlsbnfgjlpeqfmwfb`fq`bgfn/Mplefqwb`l`kfpnlgfoljwbojbofwqbpbod/Vm`lnsqb`vbofpf{jpwf`vfqslpjfmglsqfmpboofdbqujbifpgjmfqlnvq`jbslgq/Msvfpwlgjbqjlsvfaolrvjfqfnbmvfosqlsjl`qjpjp`jfqwlpfdvqlnvfqwfevfmwf`fqqbqdqbmgffef`wlsbqwfpnfgjgbsqlsjbleqf`fwjfqqbf.nbjoubqjbpelqnbpevwvqllaifwlpfdvjqqjfpdlmlqnbpnjpnlp/Vmj`l`bnjmlpjwjlpqby/_mgfajglsqvfabwlofglwfm/Abifp/Vpfpsfql`l`jmblqjdfmwjfmgb`jfmwl`/Mgjykbaobqpfq/Abobwjmbevfqybfpwjoldvfqqbfmwqbq/E{jwlo/_sfybdfmgbu/Agflfujwbqsbdjmbnfwqlpibujfqsbgqfpe/M`jo`bafyb/Mqfbppbojgbfmu/Alibs/_mbavplpajfmfpwf{wlpoofubqsvfgbmevfqwf`ln/Vm`obpfpkvnbmlwfmjglajoablvmjgbgfpw/Mpfgjwbq`qfbgl<X<W=c=k=n<R<V<\\<V<T<W<T=a=n<R<^=m<Y<Y<_<R<S=l<T=n<\\<V<Y=e<Y=o<Z<Y<v<\\<V<]<Y<[<]=g<W<R<Q<T<~=m<Y<S<R<X<A=n<R=n<R<P=k<Y<P<Q<Y=n<W<Y=n=l<\\<[<R<Q<\\<_<X<Y<P<Q<Y<x<W=c<s=l<T<Q<\\=m<Q<T=i=n<Y<P<V=n<R<_<R<X<^<R=n=n<\\<P<M<D<|<P<\\=c<K=n<R<^<\\=m<^<\\<P<Y<P=o<N<\\<V<X<^<\\<Q<\\<P=a=n<T=a=n=o<~<\\<P=n<Y=i<S=l<R=n=o=n<Q<\\<X<X<Q=c<~<R=n=n=l<T<Q<Y<U<~<\\=m<Q<T<P=m<\\<P=n<R=n=l=o<]<r<Q<T<P<T=l<Q<Y<Y<r<r<r<W<T=j=a=n<\\<r<Q<\\<Q<Y<P<X<R<P<P<R<U<X<^<Y<R<Q<R=m=o<X\fHy\fIk\fHU\fId\fHy\fIl\fHT\fIk\fHy\fHR\fHy\fIg\fHx\fH\\\fHF\fH\\\fHD\fIk\fHc\fHy\fHy\fHS\fHA\fIl\fHk\fHT\fHy\fH\\\fHH\fIg\fHU\fIg\fHj\fHF\fHU\fIl\fHC\fHU\fHC\fHR\fHH\fHy\fHI\fHRibdqbm\fHj\fHp\fHp\fIg\fHi\fH@\fHJ\fIg\fH{\fHd\fHp\fHR\fH{\fHc\fHU\fHB\fHk\fHD\fHY\fHU\fHC\fIk\fHI\fIk\fHI\fIl\fHt\fH\\\fHp\fH@\fHJ\fIl\fHy\fHd\fHp\fIl\fHY\fIk\fHD\fHd\fHD\fHc\fHU\fH\\\fHe\fHT\fHB\fIk\fHy\fHB\fHY\fIg\fH^\fIk\fHT\fH@\fHB\fHd\fHJ\fIk\fH\x7f\fH\\\fHj\fHB\fH@\fHT\fHA\fH\\\fH@\fHD\fHv\fH^\fHB\fHD\fHj\fH{\fHT\fIl\fH^\fIl4U5h5e4I5h5e5k4\\4K4N4B4]4U4C4C4K5h5e5k4\\5k4Y5d4]4V5f4]5o4K5j5d5h4K4D5f5j4U4]4Z4\\5h5o5k5j4K5f5d5i5n4K5h4U5h5f4K5j4K5h5o5j4A4F5e5n4D5h5d4A4E4K4B4]5m5n4[4U4D4C4]5o5j4I4\\4K5o5i4K4K4A4C4I5h4K5m5f5k4D4U4Z5o5f5m4D4A4G5d5i5j5d5k5d4O5j4K4@4C4K5h5k4K4_5h5i4U5j4C5h5f4_4U4D4]4Y5h5e5i5j4\\4D5k4K4O5j5k5i4G5h5o5j4F4K5h4K4A5f4G5i4Y4]4X4]4A4A5d5h5d5m5f4K4\\4K5h5o5h5i4]4E4K5j4F4K5h5m4O4D5d4B4K4Y4O5j4F4K5j5k4K5h5f4U4Z5d5d5n4C4K4D5j4B5f4]4D5j4F5h5o5i4X4K4M5d5k5f4K4D5d5n4Y4Y5d5i4K4]5n5i4O4A4C5j4A5j4U4C5i4]4O5f4K4A4E5o4F4D4C5d5j5f4@4D5i5j5k4F4A4F4@5k4E4_5j4E5f4F5i5o4]4E4V4^4E5j5m4_4D5f4F5h5h5k5h5j4K4F5h5o5n5h4D5h5i4K4U5j5k4O5d5h4X5f4M5j5d4]4O5i4K5m5f5o4D5o5h4\\4K4F4]4F4D4D4O5j5k5i4_4K5j5o4D5f4U5m5n4C4A4_5j5h5k5i4X4U4]4O5k5h4X5k4]5n4[4]4[5h4Dsqlejofpfquj`fgfebvowkjnpfoegfwbjop`lmwfmwpvsslqwpwbqwfgnfppbdfpv``fppebpkjlm?wjwof=`lvmwqzb``lvmw`qfbwfgpwlqjfpqfpvowpqvmmjmdsql`fpptqjwjmdlaif`wpujpjaoftfo`lnfbqwj`ofvmhmltmmfwtlqh`lnsbmzgzmbnj`aqltpfqsqjub`zsqlaofnPfquj`fqfpsf`wgjpsobzqfrvfpwqfpfquftfapjwfkjpwlqzeqjfmgplswjlmptlqhjmdufqpjlmnjoojlm`kbmmfotjmglt-bggqfppujpjwfgtfbwkfq`lqqf`wsqlgv`wfgjqf`welqtbqgzlv#`bmqfnlufgpvaif`w`lmwqlobq`kjuf`vqqfmwqfbgjmdojaqbqzojnjwfgnbmbdfqevqwkfqpvnnbqznb`kjmfnjmvwfpsqjubwf`lmwf{wsqldqbnpl`jfwzmvnafqptqjwwfmfmbaofgwqjddfqplvq`fpolbgjmdfofnfmwsbqwmfqejmboozsfqef`wnfbmjmdpzpwfnphffsjmd`vowvqf%rvlw8/ilvqmbosqlif`wpvqeb`fp%rvlw8f{sjqfpqfujftpabobm`fFmdojpk@lmwfmwwkqlvdkSofbpf#lsjmjlm`lmwb`wbufqbdfsqjnbqzujoobdfPsbmjpkdboofqzgf`ojmfnffwjmdnjppjlmslsvobqrvbojwznfbpvqfdfmfqbopsf`jfppfppjlmpf`wjlmtqjwfqp`lvmwfqjmjwjboqfslqwpejdvqfpnfnafqpklogjmdgjpsvwffbqojfqf{sqfppgjdjwbosj`wvqfBmlwkfqnbqqjfgwqbeej`ofbgjmd`kbmdfg`fmwqbouj`wlqzjnbdfp,qfbplmppwvgjfpefbwvqfojpwjmdnvpw#afp`kllopUfqpjlmvpvboozfsjplgfsobzjmddqltjmdlaujlvplufqobzsqfpfmwb`wjlmp?,vo=\x0e\ttqbssfqboqfbgz`fqwbjmqfbojwzpwlqbdfbmlwkfqgfphwlsleefqfgsbwwfqmvmvpvboGjdjwbo`bsjwboTfapjwfebjovqf`lmmf`wqfgv`fgBmgqljggf`bgfpqfdvobq#%bns8#bmjnbopqfofbpfBvwlnbwdfwwjmdnfwklgpmlwkjmdSlsvobq`bswjlmofwwfqp`bswvqfp`jfm`foj`fmpf`kbmdfpFmdobmg>2%bns8Kjpwlqz#>#mft#@fmwqbovsgbwfgPsf`jboMfwtlqhqfrvjqf`lnnfmwtbqmjmd@loofdfwlloabqqfnbjmpaf`bvpffof`wfgGfvwp`kejmbm`ftlqhfqprvj`hozafwtffmf{b`wozpfwwjmdgjpfbpfPl`jfwztfbslmpf{kjajw%ow8"..@lmwqlo`obppfp`lufqfglvwojmfbwwb`hpgfuj`fp+tjmgltsvqslpfwjwof>!Nlajof#hjoojmdpkltjmdJwbojbmgqlssfgkfbujozfeef`wp.2$^*8\t`lmejqn@vqqfmwbgubm`fpkbqjmdlsfmjmdgqbtjmdajoojlmlqgfqfgDfqnbmzqfobwfg?,elqn=jm`ovgftkfwkfqgfejmfgP`jfm`f`bwboldBqwj`ofavwwlmpobqdfpwvmjelqnilvqmfzpjgfabq@kj`bdlklojgbzDfmfqbosbppbdf/%rvlw8bmjnbwfeffojmdbqqjufgsbppjmdmbwvqboqlvdkoz-\t\tWkf#avw#mlwgfmpjwzAqjwbjm@kjmfpfob`h#lewqjavwfJqfobmg!#gbwb.eb`wlqpqf`fjufwkbw#jpOjaqbqzkvpabmgjm#eb`wbeebjqp@kbqofpqbgj`boaqlvdkwejmgjmdobmgjmd9obmd>!qfwvqm#ofbgfqpsobmmfgsqfnjvnsb`hbdfBnfqj`bFgjwjlm^%rvlw8Nfppbdfmffg#wlubovf>!`lnsof{ollhjmdpwbwjlmafojfufpnboofq.nlajofqf`lqgptbmw#wlhjmg#leEjqfel{zlv#bqfpjnjobqpwvgjfgnb{jnvnkfbgjmdqbsjgoz`ojnbwfhjmdglnfnfqdfgbnlvmwpelvmgfgsjlmffqelqnvobgzmbpwzklt#wl#Pvsslqwqfufmvff`lmlnzQfpvowpaqlwkfqplogjfqobqdfoz`boojmd-%rvlw8B``lvmwFgtbqg#pfdnfmwQlafqw#feelqwpSb`jej`ofbqmfgvs#tjwkkfjdkw9tf#kbufBmdfofpmbwjlmp\\pfbq`kbssojfgb`rvjqfnbppjufdqbmwfg9#ebopfwqfbwfgajddfpwafmfejwgqjujmdPwvgjfpnjmjnvnsfqkbspnlqmjmdpfoojmdjp#vpfgqfufqpfubqjbmw#qlof>!njppjmdb`kjfufsqlnlwfpwvgfmwplnflmff{wqfnfqfpwlqfalwwln9fuloufgboo#wkfpjwfnbsfmdojpktbz#wl##Bvdvpwpznalop@lnsbmznbwwfqpnvpj`bobdbjmpwpfqujmd~*+*8\x0e\tsbznfmwwqlvaof`lm`fsw`lnsbqfsbqfmwpsobzfqpqfdjlmpnlmjwlq#$$Wkf#tjmmjmdf{solqfbgbswfgDboofqzsqlgv`fbajojwzfmkbm`f`bqffqp*-#Wkf#`loof`wPfbq`k#bm`jfmwf{jpwfgellwfq#kbmgofqsqjmwfg`lmplofFbpwfqmf{slqwptjmgltp@kbmmfojoofdbomfvwqbopvddfpw\\kfbgfqpjdmjmd-kwno!=pfwwofgtfpwfqm`bvpjmd.tfahjw`objnfgIvpwj`f`kbswfquj`wjnpWklnbp#nlyjoobsqlnjpfsbqwjfpfgjwjlmlvwpjgf9ebopf/kvmgqfgLoznsj`\\avwwlmbvwklqpqfb`kfg`kqlmj`gfnbmgppf`lmgpsqlwf`wbglswfgsqfsbqfmfjwkfqdqfbwozdqfbwfqlufqboojnsqluf`lnnbmgpsf`jbopfbq`k-tlqpkjsevmgjmdwklvdkwkjdkfpwjmpwfbgvwjojwzrvbqwfq@vowvqfwfpwjmd`ofbqozf{slpfgAqltpfqojafqbo~#`bw`kSqlif`wf{bnsofkjgf+*8EolqjgbbmptfqpbooltfgFnsfqlqgfefmpfpfqjlvpeqffglnPfufqbo.avwwlmEvqwkfqlvw#le#">#mvoowqbjmfgGfmnbqhuljg+3*,boo-ipsqfufmwQfrvfpwPwfskfm\t\tTkfm#lapfquf?,k1=\x0e\tNlgfqm#sqlujgf!#bow>!alqgfqp-\t\tElq#\t\tNbmz#bqwjpwpsltfqfgsfqelqnej`wjlmwzsf#lenfgj`bowj`hfwplsslpfg@lvm`jotjwmfppivpwj`fDflqdf#Afodjvn---?,b=wtjwwfqmlwbaoztbjwjmdtbqebqf#Lwkfq#qbmhjmdskqbpfpnfmwjlmpvqujufp`klobq?,s=\x0e\t#@lvmwqzjdmlqfgolpp#leivpw#bpDflqdjbpwqbmdf?kfbg=?pwlssfg2$^*8\x0e\tjpobmgpmlwbaofalqgfq9ojpw#le`bqqjfg233/333?,k0=\t#pfufqboaf`lnfppfof`w#tfggjmd33-kwnonlmbq`klee#wkfwfb`kfqkjdkoz#ajloldzojef#lelq#fufmqjpf#le%qbrvl8sovplmfkvmwjmd+wklvdkGlvdobpiljmjmd`jq`ofpElq#wkfBm`jfmwUjfwmbnufkj`ofpv`k#bp`qzpwboubovf#>Tjmgltpfmilzfgb#pnboobppvnfg?b#jg>!elqfjdm#Boo#qjklt#wkfGjpsobzqfwjqfgkltfufqkjggfm8abwwofppffhjmd`bajmfwtbp#mlwollh#bw`lmgv`wdfw#wkfIbmvbqzkbssfmpwvqmjmdb9klufqLmojmf#Eqfm`k#ob`hjmdwzsj`bof{wqb`wfmfnjfpfufm#jedfmfqbwgf`jgfgbqf#mlw,pfbq`kafojfep.jnbdf9ol`bwfgpwbwj`-oldjm!=`lmufqwujlofmwfmwfqfgejqpw!=`jq`vjwEjmobmg`kfnjpwpkf#tbp23s{8!=bp#pv`kgjujgfg?,psbm=tjoo#afojmf#leb#dqfbwnzpwfqz,jmgf{-eboojmdgvf#wl#qbjotbz`loofdfnlmpwfqgfp`fmwjw#tjwkmv`ofbqIftjpk#sqlwfpwAqjwjpkeoltfqpsqfgj`wqfelqnpavwwlm#tkl#tbpof`wvqfjmpwbmwpvj`jgfdfmfqj`sfqjlgpnbqhfwpPl`jbo#ejpkjmd`lnajmfdqbskj`tjmmfqp?aq#,=?az#wkf#MbwvqboSqjub`z`llhjfplvw`lnfqfploufPtfgjpkaqjfeozSfqpjbmpl#nv`k@fmwvqzgfsj`wp`lovnmpklvpjmdp`qjswpmf{w#wlafbqjmdnbssjmdqfujpfgiRvfqz+.tjgwk9wjwof!=wllowjsPf`wjlmgfpjdmpWvqhjpkzlvmdfq-nbw`k+~*+*8\t\tavqmjmdlsfqbwfgfdqffpplvq`f>Qj`kbqg`olpfozsobpwj`fmwqjfp?,wq=\x0e\t`lolq9 vo#jg>!slppfppqloojmdskzpj`pebjojmdf{f`vwf`lmwfpwojmh#wlGfebvow?aq#,=\t9#wqvf/`kbqwfqwlvqjpn`obppj`sql`ffgf{sobjm?,k2=\x0e\tlmojmf-<{no#ufkfosjmdgjbnlmgvpf#wkfbjqojmffmg#..=*-bwwq+qfbgfqpklpwjmd eeeeeeqfbojyfUjm`fmwpjdmbop#pq`>!,Sqlgv`wgfpsjwfgjufqpfwfoojmdSvaoj`#kfog#jmIlpfsk#wkfbwqfbeef`wp?pwzof=b#obqdfglfpm$wobwfq/#Fofnfmwebuj`lm`qfbwlqKvmdbqzBjqslqwpff#wkfpl#wkbwNj`kbfoPzpwfnpSqldqbnp/#bmg##tjgwk>f%rvlw8wqbgjmdofew!=\tsfqplmpDlogfm#Beebjqpdqbnnbqelqnjmdgfpwqlzjgfb#le`bpf#lelogfpw#wkjp#jp-pq`#>#`bqwllmqfdjpwq@lnnlmpNvpojnpTkbw#jpjm#nbmznbqhjmdqfufbopJmgffg/frvbooz,pklt\\blvwgllqfp`bsf+Bvpwqjbdfmfwj`pzpwfn/Jm#wkf#pjwwjmdKf#boplJpobmgpB`bgfnz\t\n\n?"..Gbmjfo#ajmgjmdaol`h!=jnslpfgvwjojyfBaqbkbn+f{`fswxtjgwk9svwwjmd*-kwno+\x7f\x7f#X^8\tGBWBX#)hjw`kfmnlvmwfgb`wvbo#gjbof`wnbjmoz#\\aobmh$jmpwboof{sfqwpje+wzsfJw#bopl%`lsz8#!=Wfqnpalqm#jmLswjlmpfbpwfqmwbohjmd`lm`fqmdbjmfg#lmdljmdivpwjez`qjwj`peb`wlqzjwp#ltmbppbvowjmujwfgobpwjmdkjp#ltmkqfe>!,!#qfo>!gfufols`lm`fqwgjbdqbngloobqp`ovpwfqsks<jg>bo`lklo*8~*+*8vpjmd#b=?psbm=ufppfopqfujuboBggqfppbnbwfvqbmgqljgboofdfgjoomfpptbohjmd`fmwfqprvbojeznbw`kfpvmjejfgf{wjm`wGfefmpfgjfg#jm\t\n?"..#`vpwlnpojmhjmdOjwwof#Allh#lefufmjmdnjm-ip<bqf#wkfhlmwbhwwlgbz$p-kwno!#wbqdfw>tfbqjmdBoo#Qjd8\t~*+*8qbjpjmd#Bopl/#`qv`jbobalvw!=gf`obqf..=\t?p`ejqfel{bp#nv`kbssojfpjmgf{/#p/#avw#wzsf#>#\t\x0e\t?"..wltbqgpQf`lqgpSqjubwfElqfjdmSqfnjfq`klj`fpUjqwvboqfwvqmp@lnnfmwSltfqfgjmojmf8slufqwz`kbnafqOjujmd#ulovnfpBmwklmzoldjm!#QfobwfgF`lmlnzqfb`kfp`vwwjmddqbujwzojef#jm@kbswfq.pkbgltMlwbaof?,wg=\x0e\t#qfwvqmpwbgjvntjgdfwpubqzjmdwqbufopkfog#aztkl#bqftlqh#jmeb`vowzbmdvobqtkl#kbgbjqslqwwltm#le\t\tPlnf#$`oj`h$`kbqdfphfztlqgjw#tjoo`jwz#le+wkjp*8Bmgqft#vmjrvf#`kf`hfglq#nlqf033s{8#qfwvqm8qpjlm>!sovdjmptjwkjm#kfqpfoePwbwjlmEfgfqboufmwvqfsvaojpkpfmw#wlwfmpjlmb`wqfpp`lnf#wlejmdfqpGvhf#lesflsof/f{soljwtkbw#jpkbqnlmzb#nbilq!9!kwwsjm#kjp#nfmv!=\tnlmwkozleej`fq`lvm`jodbjmjmdfufm#jmPvnnbqzgbwf#leolzbowzejwmfppbmg#tbpfnsfqlqpvsqfnfPf`lmg#kfbqjmdQvppjbmolmdfpwBoafqwbobwfqbopfw#le#pnboo!=-bssfmggl#tjwkefgfqboabmh#leafmfbwkGfpsjwf@bsjwbodqlvmgp*/#bmg#sfq`fmwjw#eqln`olpjmd`lmwbjmJmpwfbgejewffmbp#tfoo-zbkll-qfpslmgejdkwfqlap`vqfqfeof`wlqdbmj`>#Nbwk-fgjwjmdlmojmf#sbggjmdb#tkloflmfqqlqzfbq#lefmg#le#abqqjfqtkfm#jwkfbgfq#klnf#leqfpvnfgqfmbnfgpwqlmd=kfbwjmdqfwbjmp`olvgeqtbz#le#Nbq`k#2hmltjmdjm#sbqwAfwtffmofpplmp`olpfpwujqwvboojmhp!=`qlppfgFMG#..=ebnlvp#btbqgfgOj`fmpfKfbowk#ebjqoz#tfbowkznjmjnboBeqj`bm`lnsfwfobafo!=pjmdjmdebqnfqpAqbpjo*gjp`vppqfsob`fDqfdlqzelmw#`lsvqpvfgbssfbqpnbhf#vsqlvmgfgalwk#leaol`hfgpbt#wkfleej`fp`lolvqpje+gl`vtkfm#kffmelq`fsvpk+evBvdvpw#VWE.;!=Ebmwbpzjm#nlpwjmivqfgVpvboozebqnjmd`olpvqflaif`w#gfefm`fvpf#le#Nfgj`bo?algz=\tfujgfmwaf#vpfghfz@lgfpj{wffmJpobnj` 333333fmwjqf#tjgfoz#b`wjuf#+wzsflelmf#`bm`lolq#>psfbhfqf{wfmgpSkzpj`pwfqqbjm?walgz=evmfqboujftjmdnjggof#`qj`hfwsqlskfwpkjewfggl`wlqpQvppfoo#wbqdfw`lnsb`wbodfaqbpl`jbo.avoh#lenbm#bmg?,wg=\t#kf#ofew*-ubo+*ebopf*8oldj`boabmhjmdklnf#wlmbnjmd#Bqjylmb`qfgjwp*8\t~*8\telvmgfqjm#wvqm@loojmpafelqf#Avw#wkf`kbqdfgWjwof!=@bswbjmpsfoofgdlggfppWbd#..=Bggjmd9avw#tbpQf`fmw#sbwjfmwab`h#jm>ebopf%Ojm`lomtf#hmlt@lvmwfqIvgbjpnp`qjsw#bowfqfg$^*8\t##kbp#wkfvm`ofbqFufmw$/alwk#jmmlw#boo\t\t?"..#sob`jmdkbqg#wl#`fmwfqplqw#le`ojfmwppwqffwpAfqmbqgbppfqwpwfmg#wlebmwbpzgltm#jmkbqalvqEqffglniftfoqz,balvw--pfbq`kofdfmgpjp#nbgfnlgfqm#lmoz#lmlmoz#wljnbdf!#ojmfbq#sbjmwfqbmg#mlwqbqfoz#b`qlmzngfojufqpklqwfq33%bns8bp#nbmztjgwk>!,)#?"X@wjwof#>le#wkf#oltfpw#sj`hfg#fp`bsfgvpfp#lesflsofp#Svaoj`Nbwwkftwb`wj`pgbnbdfgtbz#elqobtp#lefbpz#wl#tjmgltpwqlmd##pjnsof~`bw`k+pfufmwkjmelal{tfmw#wlsbjmwfg`jwjyfmJ#glm$wqfwqfbw-#Plnf#tt-!*8\talnajmdnbjowl9nbgf#jm-#Nbmz#`bqqjfp\x7f\x7fx~8tjtlqh#lepzmlmzngfefbwpebulqfglswj`bosbdfWqbvmofpp#pfmgjmdofew!=?`lnP`lqBoo#wkfiRvfqz-wlvqjpw@obppj`ebopf!#Tjokfonpvavqapdfmvjmfajpklsp-psojw+dolabo#elooltpalgz#lemlnjmbo@lmwb`wpf`vobqofew#wl`kjfeoz.kjggfm.abmmfq?,oj=\t\t-#Tkfm#jm#alwkgjpnjppF{solqfbotbzp#ujb#wkfpsb/]lotfoebqfqvojmd#bqqbmdf`bswbjmkjp#plmqvof#lekf#wllhjwpfoe/>3%bns8+`boofgpbnsofpwl#nbhf`ln,sbdNbqwjm#Hfmmfgzb``fswpevoo#lekbmgofgAfpjgfp,,..=?,baof#wlwbqdfwpfppfm`fkjn#wl#jwp#az#`lnnlm-njmfqbowl#wbhftbzp#wlp-lqd,obgujpfgsfmbowzpjnsof9je#wkfzOfwwfqpb#pklqwKfqafqwpwqjhfp#dqlvsp-ofmdwkeojdkwplufqobspoltoz#ofppfq#pl`jbo#?,s=\t\n\njw#jmwlqbmhfg#qbwf#levo=\x0e\t##bwwfnswsbjq#lenbhf#jwHlmwbhwBmwlmjlkbujmd#qbwjmdp#b`wjufpwqfbnpwqbssfg!*-`pp+klpwjofofbg#wlojwwof#dqlvsp/Sj`wvqf..=\x0e\t\x0e\t#qltp>!#laif`wjmufqpf?ellwfq@vpwlnU=?_,p`qploujmd@kbnafqpobufqztlvmgfgtkfqfbp">#$vmgelq#boosbqwoz#.qjdkw9Bqbajbmab`hfg#`fmwvqzvmjw#lenlajof.Fvqlsf/jp#klnfqjph#legfpjqfg@ojmwlm`lpw#lebdf#le#af`lnf#mlmf#les%rvlw8Njggof#fbg$*X3@qjwj`ppwvgjlp=%`lsz8dqlvs!=bppfnaonbhjmd#sqfppfgtjgdfw-sp9!#<#qfavjowaz#plnfElqnfq#fgjwlqpgfobzfg@bmlmj`kbg#wkfsvpkjmd`obpp>!avw#bqfsbqwjboAbazolmalwwln#`bqqjfq@lnnbmgjwp#vpfBp#tjwk`lvqpfpb#wkjqggfmlwfpbopl#jmKlvpwlm13s{8!=b``vpfgglvaof#dlbo#leEbnlvp#*-ajmg+sqjfpwp#Lmojmfjm#Ivozpw#(#!d`lmpvowgf`jnbokfosevoqfujufgjp#ufqzq$($jswolpjmd#efnbofpjp#boplpwqjmdpgbzp#lebqqjuboevwvqf#?laif`welq`jmdPwqjmd+!#,=\t\n\nkfqf#jpfm`lgfg-##Wkf#aboollmglmf#az,`lnnlmad`lolqobt#le#Jmgjbmbbuljgfgavw#wkf1s{#0s{irvfqz-bewfq#bsloj`z-nfm#bmgellwfq.>#wqvf8elq#vpfp`qffm-Jmgjbm#jnbdf#>ebnjoz/kwws9,,#%maps8gqjufqpfwfqmbopbnf#bpmlwj`fgujftfqp~*+*8\t#jp#nlqfpfbplmpelqnfq#wkf#mftjp#ivpw`lmpfmw#Pfbq`ktbp#wkftkz#wkfpkjssfgaq=?aq=tjgwk9#kfjdkw>nbgf#le`vjpjmfjp#wkbwb#ufqz#Bgnjqbo#ej{fg8mlqnbo#NjppjlmSqfpp/#lmwbqjl`kbqpfwwqz#wl#jmubgfg>!wqvf!psb`jmdjp#nlpwb#nlqf#wlwboozeboo#le~*8\x0e\t##jnnfmpfwjnf#jmpfw#lvwpbwjpezwl#ejmggltm#wlolw#le#Sobzfqpjm#Ivmfrvbmwvnmlw#wkfwjnf#wlgjpwbmwEjmmjpkpq`#>#+pjmdof#kfos#leDfqnbm#obt#bmgobafofgelqfpwp`llhjmdpsb`f!=kfbgfq.tfoo#bpPwbmofzaqjgdfp,dolabo@qlbwjb#Balvw#X3^8\t##jw/#bmgdqlvsfgafjmd#b*xwkqltkf#nbgfojdkwfqfwkj`boEEEEEE!alwwln!ojhf#b#fnsolzpojuf#jmbp#pffmsqjmwfqnlpw#leva.ojmhqfif`wpbmg#vpfjnbdf!=pv``ffgeffgjmdMv`ofbqjmelqnbwl#kfosTlnfm$pMfjwkfqNf{j`bmsqlwfjm?wbaof#az#nbmzkfbowkzobtpvjwgfujpfg-svpk+xpfoofqppjnsoz#Wkqlvdk-`llhjf#Jnbdf+logfq!=vp-ip!=#Pjm`f#vmjufqpobqdfq#lsfm#wl"..#fmgojfp#jm$^*8\x0e\t##nbqhfwtkl#jp#+!GLN@lnbmbdfglmf#elqwzsfle#Hjmdglnsqlejwpsqlslpfwl#pklt`fmwfq8nbgf#jwgqfppfgtfqf#jmnj{wvqfsqf`jpfbqjpjmdpq`#>#$nbhf#b#pf`vqfgAbswjpwulwjmd#\t\n\nubq#Nbq`k#1dqft#vs@ojnbwf-qfnlufphjoofgtbz#wkf?,kfbg=eb`f#leb`wjmd#qjdkw!=wl#tlqhqfgv`fpkbp#kbgfqf`wfgpklt+*8b`wjlm>allh#lebm#bqfb>>#!kww?kfbgfq\t?kwno=`lmelqneb`jmd#`llhjf-qfoz#lmklpwfg#-`vpwlnkf#tfmwavw#elqpsqfbg#Ebnjoz#b#nfbmplvw#wkfelqvnp-ellwbdf!=Nlajo@ofnfmwp!#jg>!bp#kjdkjmwfmpf..=?"..efnbof#jp#pffmjnsojfgpfw#wkfb#pwbwfbmg#kjpebpwfpwafpjgfpavwwlm\\alvmgfg!=?jnd#Jmelal{fufmwp/b#zlvmdbmg#bqfMbwjuf#`kfbsfqWjnflvwbmg#kbpfmdjmfptlm#wkf+nlpwozqjdkw9#ejmg#b#.alwwlnSqjm`f#bqfb#lenlqf#lepfbq`k\\mbwvqf/ofdboozsfqjlg/obmg#lelq#tjwkjmgv`fgsqlujmdnjppjofol`boozBdbjmpwwkf#tbzh%rvlw8s{8!=\x0e\tsvpkfg#babmglmmvnfqbo@fqwbjmJm#wkjpnlqf#jmlq#plnfmbnf#jpbmg/#jm`qltmfgJPAM#3.`qfbwfpL`wlafqnbz#mlw`fmwfq#obwf#jmGfefm`ffmb`wfgtjpk#wlaqlbgoz`llojmdlmolbg>jw-#Wkfqf`lufqNfnafqpkfjdkw#bppvnfp?kwno=\tsflsof-jm#lmf#>tjmgltellwfq\\b#dllg#qfhobnblwkfqp/wl#wkjp\\`llhjfsbmfo!=Olmglm/gfejmfp`qvpkfgabswjpn`lbpwbopwbwvp#wjwof!#nluf#wlolpw#jmafwwfq#jnsojfpqjuboqzpfqufqp#PzpwfnSfqkbspfp#bmg#`lmwfmgeoltjmdobpwfg#qjpf#jmDfmfpjpujft#leqjpjmd#pffn#wlavw#jm#ab`hjmdkf#tjoodjufm#bdjujmd#`jwjfp-eolt#le#Obwfq#boo#avwKjdktbzlmoz#azpjdm#lekf#glfpgjeefqpabwwfqz%bns8obpjmdofpwkqfbwpjmwfdfqwbhf#lmqfevpfg`boofg#>VP%bnsPff#wkfmbwjufpaz#wkjppzpwfn-kfbg#le9klufq/ofpajbmpvqmbnfbmg#boo`lnnlm,kfbgfq\\\\sbqbnpKbqubqg,sj{fo-qfnlubopl#olmdqlof#leiljmwozphzp`qbVmj`lgfaq#,=\x0e\tBwobmwbmv`ofvp@lvmwz/svqfoz#`lvmw!=fbpjoz#avjog#blm`oj`hb#djufmsljmwfqk%rvlw8fufmwp#fopf#x\tgjwjlmpmlt#wkf/#tjwk#nbm#tkllqd,Tfalmf#bmg`buboqzKf#gjfgpfbwwof33/333#xtjmgltkbuf#wlje+tjmgbmg#jwpplofoz#n%rvlw8qfmftfgGfwqljwbnlmdpwfjwkfq#wkfn#jmPfmbwlqVp?,b=?Hjmd#leEqbm`jp.sqlgv`kf#vpfgbqw#bmgkjn#bmgvpfg#azp`lqjmdbw#klnfwl#kbufqfobwfpjajojwzeb`wjlmAveebolojmh!=?tkbw#kfeqff#wl@jwz#le`lnf#jmpf`wlqp`lvmwfglmf#gbzmfqulvpprvbqf#~8je+dljm#tkbwjnd!#bojp#lmozpfbq`k,wvfpgbzollpfozPlolnlmpf{vbo#.#?b#kqnfgjvn!GL#MLW#Eqbm`f/tjwk#b#tbq#bmgpf`lmg#wbhf#b#=\x0e\t\x0e\t\x0e\tnbqhfw-kjdktbzglmf#jm`wjujwz!obpw!=laojdfgqjpf#wl!vmgfejnbgf#wl#Fbqoz#sqbjpfgjm#jwp#elq#kjpbwkofwfIvsjwfqZbkll"#wfqnfg#pl#nbmzqfbooz#p-#Wkf#b#tlnbm<ubovf>gjqf`w#qjdkw!#aj`z`ofb`jmd>!gbz#bmgpwbwjmdQbwkfq/kjdkfq#Leej`f#bqf#mltwjnfp/#tkfm#b#sbz#elqlm#wkjp.ojmh!=8alqgfqbqlvmg#bmmvbo#wkf#Mftsvw#wkf-`ln!#wbhjm#wlb#aqjfe+jm#wkfdqlvsp-8#tjgwkfmyznfppjnsof#jm#obwfxqfwvqmwkfqbszb#sljmwabmmjmdjmhp!=\t+*8!#qfb#sob`f_v330@bbalvw#bwq=\x0e\t\n\n``lvmw#djufp#b?P@QJSWQbjotbzwkfnfp,wlloal{AzJg+!{kvnbmp/tbw`kfpjm#plnf#je#+tj`lnjmd#elqnbwp#Vmgfq#avw#kbpkbmgfg#nbgf#azwkbm#jmefbq#legfmlwfg,jeqbnfofew#jmulowbdfjm#fb`kb%rvlw8abpf#leJm#nbmzvmgfqdlqfdjnfpb`wjlm#?,s=\x0e\t?vpwlnUb8%dw8?,jnslqwplq#wkbwnlpwoz#%bns8qf#pjyf>!?,b=?,kb#`obppsbppjufKlpw#>#TkfwkfqefqwjofUbqjlvp>X^8+ev`bnfqbp,=?,wg=b`wp#bpJm#plnf=\x0e\t\x0e\t?"lqdbmjp#?aq#,=Afjijmd`bwbo/Lgfvwp`kfvqlsfvfvphbqbdbfjodfpufmphbfpsb/]bnfmpbifvpvbqjlwqbabiln/E{j`ls/Mdjmbpjfnsqfpjpwfnbl`wvaqfgvqbmwfb/]bgjqfnsqfpbnlnfmwlmvfpwqlsqjnfqbwqbu/Epdqb`jbpmvfpwqbsql`fplfpwbglp`bojgbgsfqplmbm/Vnfqlb`vfqgln/Vpj`bnjfnaqllefqwbpbodvmlpsb/Apfpfifnsolgfqf`klbgfn/Mpsqjubglbdqfdbqfmob`fpslpjaofklwfofppfujoobsqjnfql/Vowjnlfufmwlpbq`kjul`vowvqbnvifqfpfmwqbgbbmvm`jlfnabqdlnfq`bgldqbmgfpfpwvgjlnfilqfpefaqfqlgjpf/]lwvqjpnl`/_gjdlslqwbgbfpsb`jlebnjojbbmwlmjlsfqnjwfdvbqgbqbodvmbpsqf`jlpbodvjfmpfmwjglujpjwbpw/Awvol`lml`fqpfdvmgl`lmpfileqbm`jbnjmvwlppfdvmgbwfmfnlpfef`wlpn/Mobdbpfpj/_mqfujpwbdqbmbgb`lnsqbqjmdqfpldbq`/Abb``j/_mf`vbglqrvjfmfpjm`ovplgfafq/Mnbwfqjbklnaqfpnvfpwqbslgq/Abnb/]bmb/Vowjnbfpwbnlplej`jbowbnajfmmjmd/Vmpbovglpslgfnlpnfilqbqslpjwjlmavpjmfppklnfsbdfpf`vqjwzobmdvbdfpwbmgbqg`bnsbjdmefbwvqfp`bwfdlqzf{wfqmbo`kjogqfmqfpfqufgqfpfbq`kf{`kbmdfebulqjwfwfnsobwfnjojwbqzjmgvpwqzpfquj`fpnbwfqjbosqlgv`wpy.jmgf{9`lnnfmwpplewtbqf`lnsofwf`bofmgbqsobwelqnbqwj`ofpqfrvjqfgnlufnfmwrvfpwjlmavjogjmdslojwj`pslppjaofqfojdjlmskzpj`boeffgab`hqfdjpwfqsj`wvqfpgjpbaofgsqlwl`lobvgjfm`fpfwwjmdpb`wjujwzfofnfmwpofbqmjmdbmzwkjmdbapwqb`wsqldqfpplufqujftnbdbyjmff`lmlnj`wqbjmjmdsqfppvqfubqjlvp#?pwqlmd=sqlsfqwzpklssjmdwldfwkfqbgubm`fgafkbujlqgltmolbgefbwvqfgellwaboopfof`wfgObmdvbdfgjpwbm`fqfnfnafqwqb`hjmdsbpptlqgnlgjejfgpwvgfmwpgjqf`wozejdkwjmdmlqwkfqmgbwbabpfefpwjuboaqfbhjmdol`bwjlmjmwfqmfwgqlsgltmsqb`wj`ffujgfm`fevm`wjlmnbqqjbdfqfpslmpfsqlaofnpmfdbwjufsqldqbnpbmbozpjpqfofbpfgabmmfq!=svq`kbpfsloj`jfpqfdjlmbo`qfbwjufbqdvnfmwallhnbqhqfefqqfq`kfnj`bogjujpjlm`booab`hpfsbqbwfsqlif`wp`lmeoj`wkbqgtbqfjmwfqfpwgfojufqznlvmwbjmlawbjmfg>#ebopf8elq+ubq#b``fswfg`bsb`jwz`lnsvwfqjgfmwjwzbjq`qbewfnsolzfgsqlslpfgglnfpwj`jm`ovgfpsqlujgfgklpsjwboufqwj`bo`loobspfbssqlb`ksbqwmfqpoldl!=?bgbvdkwfqbvwklq!#`vowvqboebnjojfp,jnbdfp,bppfnaozsltfqevowfb`kjmdejmjpkfggjpwqj`w`qjwj`bo`dj.ajm,svqslpfpqfrvjqfpfof`wjlmaf`lnjmdsqlujgfpb`bgfnj`f{fq`jpfb`wvbooznfgj`jmf`lmpwbmwb``jgfmwNbdbyjmfgl`vnfmwpwbqwjmdalwwln!=lapfqufg9#%rvlw8f{wfmgfgsqfujlvpPlewtbqf`vpwlnfqgf`jpjlmpwqfmdwkgfwbjofgpojdkwozsobmmjmdwf{wbqfb`vqqfm`zfufqzlmfpwqbjdkwwqbmpefqslpjwjufsqlgv`fgkfqjwbdfpkjssjmdbaplovwfqf`fjufgqfofubmwavwwlm!#ujlofm`fbmztkfqfafmfejwpobvm`kfgqf`fmwozboojbm`felooltfgnvowjsofavoofwjmjm`ovgfgl``vqqfgjmwfqmbo\'+wkjp*-qfsvaoj`=?wq=?wg`lmdqfppqf`lqgfgvowjnbwfplovwjlm?vo#jg>!gjp`lufqKlnf?,b=tfapjwfpmfwtlqhpbowklvdkfmwjqfoznfnlqjbonfppbdfp`lmwjmvfb`wjuf!=plnftkbwuj`wlqjbTfpwfqm##wjwof>!Ol`bwjlm`lmwqb`wujpjwlqpGltmolbgtjwklvw#qjdkw!=\tnfbpvqfptjgwk#>#ubqjbaofjmuloufgujqdjmjbmlqnboozkbssfmfgb``lvmwppwbmgjmdmbwjlmboQfdjpwfqsqfsbqfg`lmwqlopb``vqbwfajqwkgbzpwqbwfdzleej`jbodqbskj`p`qjnjmboslppjaoz`lmpvnfqSfqplmbopsfbhjmdubojgbwfb`kjfufg-isd!#,=nb`kjmfp?,k1=\t##hfztlqgpeqjfmgozaqlwkfqp`lnajmfglqjdjmbo`lnslpfgf{sf`wfgbgfrvbwfsbhjpwbmeloolt!#ubovbaof?,obafo=qfobwjufaqjmdjmdjm`qfbpfdlufqmlqsovdjmp,Ojpw#le#Kfbgfq!=!#mbnf>!#+%rvlw8dqbgvbwf?,kfbg=\t`lnnfq`fnbobzpjbgjqf`wlqnbjmwbjm8kfjdkw9p`kfgvof`kbmdjmdab`h#wl#`bwkloj`sbwwfqmp`lolq9# dqfbwfpwpvssojfpqfojbaof?,vo=\t\n\n?pfof`w#`jwjyfmp`olwkjmdtbw`kjmd?oj#jg>!psf`jej``bqqzjmdpfmwfm`f?`fmwfq=`lmwqbpwwkjmhjmd`bw`k+f*plvwkfqmNj`kbfo#nfq`kbmw`bqlvpfosbggjmd9jmwfqjlq-psojw+!ojybwjlmL`wlafq#*xqfwvqmjnsqlufg..%dw8\t\t`lufqbdf`kbjqnbm-smd!#,=pvaif`wpQj`kbqg#tkbwfufqsqlabaozqf`lufqzabpfabooivgdnfmw`lmmf`w--`pp!#,=#tfapjwfqfslqwfggfebvow!,=?,b=\x0e\tfof`wqj`p`lwobmg`qfbwjlmrvbmwjwz-#JPAM#3gjg#mlw#jmpwbm`f.pfbq`k.!#obmd>!psfbhfqp@lnsvwfq`lmwbjmpbq`kjufpnjmjpwfqqfb`wjlmgjp`lvmwJwbojbml`qjwfqjbpwqlmdoz9#$kwws9$p`qjsw$`lufqjmdleefqjmdbssfbqfgAqjwjpk#jgfmwjezEb`fallhmvnfqlvpufkj`ofp`lm`fqmpBnfqj`bmkbmgojmdgju#jg>!Tjoojbn#sqlujgfq\\`lmwfmwb``vqb`zpf`wjlm#bmgfqplmeof{jaof@bwfdlqzobtqfm`f?p`qjsw=obzlvw>!bssqlufg#nb{jnvnkfbgfq!=?,wbaof=Pfquj`fpkbnjowlm`vqqfmw#`bmbgjbm`kbmmfop,wkfnfp,,bqwj`oflswjlmboslqwvdboubovf>!!jmwfqubotjqfofppfmwjwofgbdfm`jfpPfbq`k!#nfbpvqfgwklvpbmgpsfmgjmd%kfoojs8mft#Gbwf!#pjyf>!sbdfMbnfnjggof!#!#,=?,b=kjggfm!=pfrvfm`fsfqplmbolufqeoltlsjmjlmpjoojmljpojmhp!=\t\n?wjwof=ufqpjlmppbwvqgbzwfqnjmbojwfnsqlsfmdjmffqpf`wjlmpgfpjdmfqsqlslpbo>!ebopf!Fpsb/]loqfofbpfppvanjw!#fq%rvlw8bggjwjlmpznswlnplqjfmwfgqfplvq`fqjdkw!=?sofbpvqfpwbwjlmpkjpwlqz-ofbujmd##alqgfq>`lmwfmwp`fmwfq!=-\t\tPlnf#gjqf`wfgpvjwbaofavodbqjb-pklt+*8gfpjdmfgDfmfqbo#`lm`fswpF{bnsofptjoojbnpLqjdjmbo!=?psbm=pfbq`k!=lsfqbwlqqfrvfpwpb#%rvlw8booltjmdGl`vnfmwqfujpjlm-#\t\tWkf#zlvqpfoe@lmwb`w#nj`kjdbmFmdojpk#`lovnajbsqjlqjwzsqjmwjmdgqjmhjmdeb`jojwzqfwvqmfg@lmwfmw#leej`fqpQvppjbm#dfmfqbwf.;;6:.2!jmgj`bwfebnjojbq#rvbojwznbqdjm93#`lmwfmwujftslqw`lmwb`wp.wjwof!=slqwbaof-ofmdwk#fojdjaofjmuloufpbwobmwj`lmolbg>!gfebvow-pvssojfgsbznfmwpdolppbqz\t\tBewfq#dvjgbm`f?,wg=?wgfm`lgjmdnjggof!=`bnf#wl#gjpsobzpp`lwwjpkilmbwkbmnbilqjwztjgdfwp-`ojmj`bowkbjobmgwfb`kfqp?kfbg=\t\nbeef`wfgpvsslqwpsljmwfq8wlPwqjmd?,pnboo=lhobklnbtjoo#af#jmufpwlq3!#bow>!klojgbzpQfplvq`foj`fmpfg#+tkj`k#-#Bewfq#`lmpjgfqujpjwjmdf{solqfqsqjnbqz#pfbq`k!#bmgqljg!rvj`hoz#nffwjmdpfpwjnbwf8qfwvqm#8`lolq9 #kfjdkw>bssqlubo/#%rvlw8#`kf`hfg-njm-ip!nbdmfwj`=?,b=?,kelqf`bpw-#Tkjof#wkvqpgbzgufqwjpf%fb`vwf8kbp@obppfubovbwflqgfqjmdf{jpwjmdsbwjfmwp#Lmojmf#`lolqbglLswjlmp!`bnsafoo?"..#fmg?,psbm=??aq#,=\x0e\t\\slsvsp\x7fp`jfm`fp/%rvlw8#rvbojwz#Tjmgltp#bppjdmfgkfjdkw9#?a#`obppof%rvlw8#ubovf>!#@lnsbmzf{bnsofp?jeqbnf#afojfufpsqfpfmwpnbqpkboosbqw#le#sqlsfqoz*-\t\tWkf#wb{lmlnznv`k#le#?,psbm=\t!#gbwb.pqwvdv/Fpp`qlooWl#sqlif`w?kfbg=\x0e\tbwwlqmfzfnskbpjppslmplqpebm`zal{tlqog$p#tjogojef`kf`hfg>pfppjlmpsqldqbnns{8elmw.#Sqlif`wilvqmbopafojfufgub`bwjlmwklnsplmojdkwjmdbmg#wkf#psf`jbo#alqgfq>3`kf`hjmd?,walgz=?avwwlm#@lnsofwf`ofbqej{\t?kfbg=\tbqwj`of#?pf`wjlmejmgjmdpqlof#jm#slsvobq##L`wlafqtfapjwf#f{slpvqfvpfg#wl##`kbmdfplsfqbwfg`oj`hjmdfmwfqjmd`lnnbmgpjmelqnfg#mvnafqp##?,gju=`qfbwjmdlmPvanjwnbqzobmg`loofdfpbmbozwj`ojpwjmdp`lmwb`w-olddfgJmbgujplqzpjaojmdp`lmwfmw!p%rvlw8*p-#Wkjp#sb`hbdfp`kf`hal{pvddfpwpsqfdmbmwwlnlqqltpsb`jmd>j`lm-smdibsbmfpf`lgfabpfavwwlm!=dbnaojmdpv`k#bp#/#tkjof#?,psbm=#njpplvqjpslqwjmdwls92s{#-?,psbm=wfmpjlmptjgwk>!1obyzolbgmlufnafqvpfg#jm#kfjdkw>!`qjsw!=\t%maps8?,?wq=?wg#kfjdkw91,sqlgv`w`lvmwqz#jm`ovgf#ellwfq!#%ow8"..#wjwof!=?,irvfqz-?,elqn=\t+\vBl\bQ\x7f*+\vUm\x05Gx*kqubwphjjwbojbmlqln/Nm(ow/Pqh/Kf4K4]4C5dwbnaj/Emmlwj`jbpnfmpbifpsfqplmbpgfqf`klpmb`jlmbopfquj`jl`lmwb`wlvpvbqjlpsqldqbnbdlajfqmlfnsqfpbpbmvm`jlpubofm`jb`lolnajbgfpsv/Epgfslqwfpsqlzf`wlsqlgv`wls/Vaoj`lmlplwqlpkjpwlqjbsqfpfmwfnjoolmfpnfgjbmwfsqfdvmwbbmwfqjlqqf`vqplpsqlaofnbpbmwjbdlmvfpwqlplsjmj/_mjnsqjnjqnjfmwqbpbn/Eqj`bufmgfglqpl`jfgbgqfpsf`wlqfbojybqqfdjpwqlsbobaqbpjmwfq/Epfmwlm`fpfpsf`jbonjfnaqlpqfbojgbg`/_qglabybqbdlybs/Mdjmbppl`jbofpaolrvfbqdfpwj/_mborvjofqpjpwfnbp`jfm`jbp`lnsofwlufqpj/_m`lnsofwbfpwvgjlps/Vaoj`blaifwjulboj`bmwfavp`bglq`bmwjgbgfmwqbgbpb``jlmfpbq`kjulppvsfqjlqnbzlq/Abbofnbmjbevm`j/_m/Vowjnlpkb`jfmglbrvfoolpfgj`j/_mefqmbmglbnajfmwfeb`fallhmvfpwqbp`ojfmwfpsql`fplpabpwbmwfsqfpfmwbqfslqwbq`lmdqfplsvaoj`bq`lnfq`jl`lmwqbwli/_ufmfpgjpwqjwlw/E`mj`b`lmivmwlfmfqd/Abwqbabibqbpwvqjbpqf`jfmwfvwjojybqalofw/Ampboubglq`lqqf`wbwqbabilpsqjnfqlpmfdl`jlpojafqwbggfwboofpsbmwboobsq/_{jnlbonfq/Abbmjnbofprvj/Emfp`lqby/_mpf``j/_mavp`bmglls`jlmfpf{wfqjlq`lm`fswlwlgbu/Abdbofq/Abfp`qjajqnfgj`jmboj`fm`jb`lmpvowbbpsf`wlp`q/Awj`bg/_obqfpivpwj`jbgfafq/Mmsfq/Alglmf`fpjwbnbmwfmfqsfrvf/]lqf`jajgbwqjavmbowfmfqjef`bm`j/_m`bmbqjbpgfp`bqdbgjufqplpnboolq`bqfrvjfqfw/E`mj`lgfafq/Abujujfmgbejmbmybpbgfobmwfevm`jlmb`lmpfilpgje/A`jo`jvgbgfpbmwjdvbpbubmybgbw/Eqnjmlvmjgbgfpp/Mm`kfy`bnsb/]bplewlmj`qfujpwbp`lmwjfmfpf`wlqfpnlnfmwlpeb`vowbg`q/Egjwlgjufqpbppvsvfpwleb`wlqfppfdvmglpsfrvf/]b<_<R<X<\\<Y=m<W<T<Y=m=n=`<]=g<W<R<]=g=n=`=a=n<R<P<y=m<W<T=n<R<_<R<P<Y<Q=c<^=m<Y=i=a=n<R<U<X<\\<Z<Y<]=g<W<T<_<R<X=o<X<Y<Q=`=a=n<R=n<]=g<W<\\=m<Y<]=c<R<X<T<Q=m<Y<]<Y<Q<\\<X<R=m<\\<U=n=h<R=n<R<Q<Y<_<R=m<^<R<T=m<^<R<U<T<_=l=g=n<R<Z<Y<^=m<Y<P=m<^<R=b<W<T=d=`=a=n<T=i<S<R<V<\\<X<Q<Y<U<X<R<P<\\<P<T=l<\\<W<T<]<R=n<Y<P=o=i<R=n=c<X<^=o=i=m<Y=n<T<W=b<X<T<X<Y<W<R<P<T=l<Y=n<Y<]=c=m<^<R<Y<^<T<X<Y=k<Y<_<R=a=n<T<P=m=k<Y=n=n<Y<P=g=j<Y<Q=g=m=n<\\<W<^<Y<X=`=n<Y<P<Y<^<R<X=g=n<Y<]<Y<^=g=d<Y<Q<\\<P<T=n<T<S<\\=n<R<P=o<S=l<\\<^<W<T=j<\\<R<X<Q<\\<_<R<X=g<[<Q<\\=b<P<R<_=o<X=l=o<_<^=m<Y<U<T<X<Y=n<V<T<Q<R<R<X<Q<R<X<Y<W<\\<X<Y<W<Y=m=l<R<V<T=b<Q=c<^<Y=m=`<y=m=n=`=l<\\<[<\\<Q<\\=d<T4K5h5h5k4K5h4F5f4@5i5f4U4B4K4Y4E4K5h4\\5f4U5h5f5k4@4C5f4C4K5h4N5j4K5h4]4C4F4A5o5i4Y5m4A4E5o4K5j4F4K5h5h5f5f5o5d5j4X4D5o4E5m5f5k4K4D5j4K4F4A5d4K4M4O5o4G4]4B5h4K5h4K5h4A4D4C5h5f5h4C4]5d4_4K4Z4V4[4F5o5d5j5k5j4K5o4_4K4A4E5j4K4C5f4K5h4[4D4U5h5f5o4X5o4]4K5f5i5o5j5i5j5k4K4X4]5o4E4]4J5f4_5j4X5f4[5i4K4\\4K4K5h5m5j4X4D4K4D4F4U4D4]4]4A5i4E5o4K5m4E5f5n5d5h5i4]5o4^5o5h5i4E4O4A5i4C5n5h4D5f5f4U5j5f4Y5d4]4E4[4]5f5n4X4K4]5o4@5d4K5h4O4B4]5e5i4U5j4K4K4D4A4G4U4]5d4Z4D4X5o5h5i4_4@5h4D5j4K5j4B4K5h4C5o4F4K4D5o5h5f4E4D4C5d5j4O5f4Z4K5f5d4@4C5m4]5f5n5o4F4D4F4O5m4Z5h5i4[4D4B4K5o4G4]4D4K4]5o4K5m4Z5h4K4A5h5e5j5m4_5k4O5f4K5i4]4C5d4C4O5j5k4K4C5f5j4K4K5h4K5j5i4U4]4Z4F4U5h5i4C4K4B5h5i5i5o5j\x03\x03\x03\x03\x03\x03\x03\x03\x02\x03\x02\x03\x02\x03\x02\x03\x01\x03\x01\x03\x01\x03\x01\x03\x07\x03\x07\x03\x07\x03\x07\x03\x03\x02\x01\0\x07\x06\x05\x04\x04\x05\x06\x07\0\x01\x02\x03\v\n\t\b\x0f\x0e\r\f\f\r\x0e\x0f\b\t\n\v\x13\x12\x11\x10\x17\x16\x15\x14\x14\x15\x16\x17\x10\x11\x12\x13\x1b\x1a\x19\x18\x1f\x1e\x1d\x1c\x1c\x1d\x1e\x1f\x18\x19\x1a\x1b\x13\x13\x13\x13\x03\x03\x03\x03\x03\x03\x03\x03\x13\x13\x13\x13\x02\x03\x03\x03\x01\x03\x03\x03\x01\x03\x03\x03\x02\x03\x03\x03\x02\x03\x03\x03\0\x03\x03\x03\x13\x13\x03\x02\x03\x03\x03\x02\x03\x03\x13\x13\x03\x02\x03\x03\x03\v\x03\v\x03\v\x03\v\x03\x03\x03\x02\x03\x01\x03\0\x03\x07\x03\x06\x03\x05\x03\x04qfplvq`fp`lvmwqjfprvfpwjlmpfrvjsnfmw`lnnvmjwzbubjobaofkjdkojdkwGWG,{kwnonbqhfwjmdhmltofgdfplnfwkjmd`lmwbjmfqgjqf`wjlmpvap`qjafbgufqwjpf`kbqb`wfq!#ubovf>!?,pfof`w=Bvpwqbojb!#`obpp>!pjwvbwjlmbvwklqjwzelooltjmdsqjnbqjozlsfqbwjlm`kboofmdfgfufolsfgbmlmznlvpevm`wjlm#evm`wjlmp`lnsbmjfppwqv`wvqfbdqffnfmw!#wjwof>!slwfmwjbofgv`bwjlmbqdvnfmwppf`lmgbqz`lszqjdkwobmdvbdfpf{`ovpjuf`lmgjwjlm?,elqn=\x0e\tpwbwfnfmwbwwfmwjlmAjldqbskz~#fopf#x\tplovwjlmptkfm#wkf#Bmbozwj`pwfnsobwfpgbmdfqlvppbwfoojwfgl`vnfmwpsvaojpkfqjnslqwbmwsqlwlwzsfjmeovfm`f%qbrvl8?,feef`wjufdfmfqboozwqbmpelqnafbvwjevowqbmpslqwlqdbmjyfgsvaojpkfgsqlnjmfmwvmwjo#wkfwkvnambjoMbwjlmbo#-el`vp+*8lufq#wkf#njdqbwjlmbmmlvm`fgellwfq!=\tf{`fswjlmofpp#wkbmf{sfmpjufelqnbwjlmeqbnftlqhwfqqjwlqzmgj`bwjlm`vqqfmwoz`obppMbnf`qjwj`jpnwqbgjwjlmfopftkfqfBof{bmgfqbssljmwfgnbwfqjbopaqlbg`bpwnfmwjlmfgbeejojbwf?,lswjlm=wqfbwnfmwgjeefqfmw,gfebvow-Sqfpjgfmwlm`oj`h>!ajldqbskzlwkfqtjpfsfqnbmfmwEqbm/KbjpKlooztllgf{sbmpjlmpwbmgbqgp?,pwzof=\tqfgv`wjlmGf`fnafq#sqfefqqfg@bnaqjgdflsslmfmwpAvpjmfpp#`lmevpjlm=\t?wjwof=sqfpfmwfgf{sobjmfgglfp#mlw#tlqogtjgfjmwfqeb`fslpjwjlmpmftpsbsfq?,wbaof=\tnlvmwbjmpojhf#wkf#fppfmwjboejmbm`jbopfof`wjlmb`wjlm>!,babmglmfgFgv`bwjlmsbqpfJmw+pwbajojwzvmbaof#wl?,wjwof=\tqfobwjlmpMlwf#wkbwfeej`jfmwsfqelqnfgwtl#zfbqpPjm`f#wkfwkfqfelqftqbssfq!=bowfqmbwfjm`qfbpfgAbwwof#lesfq`fjufgwqzjmd#wlmf`fppbqzslqwqbzfgfof`wjlmpFojybafwk?,jeqbnf=gjp`lufqzjmpvqbm`fp-ofmdwk8ofdfmgbqzDfldqbskz`bmgjgbwf`lqslqbwfplnfwjnfppfquj`fp-jmkfqjwfg?,pwqlmd=@lnnvmjwzqfojdjlvpol`bwjlmp@lnnjwwffavjogjmdpwkf#tlqogml#olmdfqafdjmmjmdqfefqfm`f`bmmlw#afeqfrvfm`zwzsj`boozjmwl#wkf#qfobwjuf8qf`lqgjmdsqfpjgfmwjmjwjboozwf`kmjrvfwkf#lwkfqjw#`bm#aff{jpwfm`fvmgfqojmfwkjp#wjnfwfofsklmfjwfnp`lsfsqb`wj`fpbgubmwbdf*8qfwvqm#Elq#lwkfqsqlujgjmdgfnl`qb`zalwk#wkf#f{wfmpjufpveefqjmdpvsslqwfg`lnsvwfqp#evm`wjlmsqb`wj`bopbjg#wkbwjw#nbz#afFmdojpk?,eqln#wkf#p`kfgvofggltmolbgp?,obafo=\tpvpsf`wfgnbqdjm9#3psjqjwvbo?,kfbg=\t\tnj`qlplewdqbgvboozgjp`vppfgkf#af`bnff{f`vwjufirvfqz-ipklvpfklog`lmejqnfgsvq`kbpfgojwfqboozgfpwqlzfgvs#wl#wkfubqjbwjlmqfnbjmjmdjw#jp#mlw`fmwvqjfpIbsbmfpf#bnlmd#wkf`lnsofwfgbodlqjwknjmwfqfpwpqfafoojlmvmgfejmfgfm`lvqbdfqfpjybaofjmuloujmdpfmpjwjufvmjufqpbosqlujpjlm+bowklvdkefbwvqjmd`lmgv`wfg*/#tkj`k#`lmwjmvfg.kfbgfq!=Efaqvbqz#mvnfqlvp#lufqeolt9`lnslmfmweqbdnfmwpf{`foofmw`lopsbm>!wf`kmj`bomfbq#wkf#Bgubm`fg#plvq`f#lef{sqfppfgKlmd#Hlmd#Eb`fallhnvowjsof#nf`kbmjpnfofubwjlmleefmpjuf?,elqn=\t\npslmplqfggl`vnfmw-lq#%rvlw8wkfqf#bqfwklpf#tklnlufnfmwpsql`fppfpgjeej`vowpvanjwwfgqf`lnnfmg`lmujm`fgsqlnlwjmd!#tjgwk>!-qfsob`f+`obppj`bo`lbojwjlmkjp#ejqpwgf`jpjlmpbppjpwbmwjmgj`bwfgfulovwjlm.tqbssfq!fmlvdk#wlbolmd#wkfgfojufqfg..=\x0e\t?"..Bnfqj`bm#sqlwf`wfgMlufnafq#?,pwzof=?evqmjwvqfJmwfqmfw##lmaovq>!pvpsfmgfgqf`jsjfmwabpfg#lm#Nlqflufq/balojpkfg`loof`wfgtfqf#nbgffnlwjlmbofnfqdfm`zmbqqbwjufbgul`bwfps{8alqgfq`lnnjwwfggjq>!owq!fnsolzffpqfpfbq`k-#pfof`wfgpv``fpplq`vpwlnfqpgjpsobzfgPfswfnafqbgg@obpp+Eb`fallh#pvddfpwfgbmg#obwfqlsfqbwjmdfobalqbwfPlnfwjnfpJmpwjwvwf`fqwbjmozjmpwboofgelooltfqpIfqvpbofnwkfz#kbuf`lnsvwjmddfmfqbwfgsqlujm`fpdvbqbmwffbqajwqbqzqf`ldmjyftbmwfg#wls{8tjgwk9wkflqz#leafkbujlvqTkjof#wkffpwjnbwfgafdbm#wl#jw#af`bnfnbdmjwvgfnvpw#kbufnlqf#wkbmGjqf`wlqzf{wfmpjlmpf`qfwbqzmbwvqboozl``vqqjmdubqjbaofpdjufm#wkfsobwelqn-?,obafo=?ebjofg#wl`lnslvmgphjmgp#le#pl`jfwjfpbolmdpjgf#..%dw8\t\tplvwktfpwwkf#qjdkwqbgjbwjlmnbz#kbuf#vmfp`bsf+pslhfm#jm!#kqfe>!,sqldqbnnflmoz#wkf#`lnf#eqlngjqf`wlqzavqjfg#jmb#pjnjobqwkfz#tfqf?,elmw=?,Mlqtfdjbmpsf`jejfgsqlgv`jmdsbppfmdfq+mft#Gbwfwfnslqbqzej`wjlmboBewfq#wkffrvbwjlmpgltmolbg-qfdvobqozgfufolsfqbaluf#wkfojmhfg#wlskfmlnfmbsfqjlg#lewllowjs!=pvapwbm`fbvwlnbwj`bpsf`w#leBnlmd#wkf`lmmf`wfgfpwjnbwfpBjq#Elq`fpzpwfn#lelaif`wjufjnnfgjbwfnbhjmd#jwsbjmwjmdp`lmrvfqfgbqf#pwjoosql`fgvqfdqltwk#lekfbgfg#azFvqlsfbm#gjujpjlmpnlof`vofpeqbm`kjpfjmwfmwjlmbwwqb`wfg`kjogkllgbopl#vpfggfgj`bwfgpjmdbslqfgfdqff#leebwkfq#le`lmeoj`wp?,b=?,s=\t`bnf#eqlntfqf#vpfgmlwf#wkbwqf`fjujmdF{f`vwjuffufm#nlqfb``fpp#wl`lnnbmgfqSlojwj`bonvpj`jbmpgfoj`jlvpsqjplmfqpbgufmw#leVWE.;!#,=?"X@GBWBX!=@lmwb`wPlvwkfqm#ad`lolq>!pfqjfp#le-#Jw#tbp#jm#Fvqlsfsfqnjwwfgubojgbwf-bssfbqjmdleej`jboppfqjlvpoz.obmdvbdfjmjwjbwfgf{wfmgjmdolmd.wfqnjmeobwjlmpv`k#wkbwdfw@llhjfnbqhfg#az?,avwwlm=jnsofnfmwavw#jw#jpjm`qfbpfpgltm#wkf#qfrvjqjmdgfsfmgfmw..=\t?"..#jmwfqujftTjwk#wkf#`lsjfp#le`lmpfmpvptbp#avjowUfmfyvfob+elqnfqozwkf#pwbwfsfqplmmfopwqbwfdj`ebulvq#lejmufmwjlmTjhjsfgjb`lmwjmfmwujqwvbooztkj`k#tbpsqjm`jsof@lnsofwf#jgfmwj`bopklt#wkbwsqjnjwjufbtbz#eqlnnlof`vobqsqf`jpfozgjpploufgVmgfq#wkfufqpjlm>!=%maps8?,Jw#jp#wkf#Wkjp#jp#tjoo#kbuflqdbmjpnpplnf#wjnfEqjfgqj`ktbp#ejqpwwkf#lmoz#eb`w#wkbwelqn#jg>!sqf`fgjmdWf`kmj`boskzpj`jpwl``vqp#jmmbujdbwlqpf`wjlm!=psbm#jg>!plvdkw#wlafolt#wkfpvqujujmd~?,pwzof=kjp#gfbwkbp#jm#wkf`bvpfg#azsbqwjboozf{jpwjmd#vpjmd#wkftbp#djufmb#ojpw#leofufop#lemlwjlm#leLeej`jbo#gjpnjppfgp`jfmwjpwqfpfnaofpgvsoj`bwff{solpjufqf`lufqfgboo#lwkfqdboofqjfpxsbggjmd9sflsof#leqfdjlm#lebggqfppfpbppl`jbwfjnd#bow>!jm#nlgfqmpklvog#afnfwklg#leqfslqwjmdwjnfpwbnsmffgfg#wlwkf#Dqfbwqfdbqgjmdpffnfg#wlujftfg#bpjnsb`w#lmjgfb#wkbwwkf#Tlqogkfjdkw#lef{sbmgjmdWkfpf#bqf`vqqfmw!=`bqfevooznbjmwbjmp`kbqdf#le@obppj`bobggqfppfgsqfgj`wfgltmfqpkjs?gju#jg>!qjdkw!=\x0e\tqfpjgfm`fofbuf#wkf`lmwfmw!=bqf#lewfm##~*+*8\x0e\tsqlabaoz#Sqlefpplq.avwwlm!#qfpslmgfgpbzp#wkbwkbg#wl#afsob`fg#jmKvmdbqjbmpwbwvp#lepfqufp#bpVmjufqpbof{f`vwjlmbddqfdbwfelq#tkj`kjmef`wjlmbdqffg#wlkltfufq/#slsvobq!=sob`fg#lm`lmpwqv`wfof`wlqbopznalo#lejm`ovgjmdqfwvqm#wlbq`kjwf`w@kqjpwjbmsqfujlvp#ojujmd#jmfbpjfq#wlsqlefpplq\t%ow8"..#feef`w#lebmbozwj`ptbp#wbhfmtkfqf#wkfwllh#lufqafojfe#jmBeqjhbbmpbp#ebq#bpsqfufmwfgtlqh#tjwkb#psf`jbo?ejfogpfw@kqjpwnbpQfwqjfufg\t\tJm#wkf#ab`h#jmwlmlqwkfbpwnbdbyjmfp=?pwqlmd=`lnnjwwffdlufqmjmddqlvsp#lepwlqfg#jmfpwbaojpkb#dfmfqbojwp#ejqpwwkfjq#ltmslsvobwfgbm#laif`w@bqjaafbmboolt#wkfgjpwqj`wptjp`lmpjmol`bwjlm-8#tjgwk9#jmkbajwfgPl`jbojpwIbmvbqz#2?,ellwfq=pjnjobqoz`klj`f#lewkf#pbnf#psf`jej`#avpjmfpp#Wkf#ejqpw-ofmdwk8#gfpjqf#wlgfbo#tjwkpjm`f#wkfvpfqBdfmw`lm`fjufgjmgf{-sksbp#%rvlw8fmdbdf#jmqf`fmwoz/eft#zfbqptfqf#bopl\t?kfbg=\t?fgjwfg#azbqf#hmltm`jwjfp#jmb``fpphfz`lmgfnmfgbopl#kbufpfquj`fp/ebnjoz#leP`kllo#le`lmufqwfgmbwvqf#le#obmdvbdfnjmjpwfqp?,laif`w=wkfqf#jp#b#slsvobqpfrvfm`fpbgul`bwfgWkfz#tfqfbmz#lwkfqol`bwjlm>fmwfq#wkfnv`k#nlqfqfeof`wfgtbp#mbnfglqjdjmbo#b#wzsj`botkfm#wkfzfmdjmffqp`lvog#mlwqfpjgfmwptfgmfpgbzwkf#wkjqg#sqlgv`wpIbmvbqz#1tkbw#wkfzb#`fqwbjmqfb`wjlmpsql`fpplqbewfq#kjpwkf#obpw#`lmwbjmfg!=?,gju=\t?,b=?,wg=gfsfmg#lmpfbq`k!=\tsjf`fp#le`lnsfwjmdQfefqfm`fwfmmfppfftkj`k#kbp#ufqpjlm>?,psbm=#??,kfbgfq=djufp#wkfkjpwlqjbmubovf>!!=sbggjmd93ujft#wkbwwldfwkfq/wkf#nlpw#tbp#elvmgpvapfw#lebwwb`h#lm`kjogqfm/sljmwp#lesfqplmbo#slpjwjlm9boofdfgoz@ofufobmgtbp#obwfqbmg#bewfqbqf#djufmtbp#pwjoop`qloojmdgfpjdm#lenbhfp#wkfnv`k#ofppBnfqj`bmp-\t\tBewfq#/#avw#wkfNvpfvn#leolvjpjbmb+eqln#wkfnjmmfplwbsbqwj`ofpb#sql`fppGlnjmj`bmulovnf#leqfwvqmjmdgfefmpjuf33s{\x7fqjdknbgf#eqlnnlvpflufq!#pwzof>!pwbwfp#le+tkj`k#jp`lmwjmvfpEqbm`jp`lavjogjmd#tjwklvw#btjwk#plnftkl#tlvogb#elqn#leb#sbqw#leafelqf#jwhmltm#bp##Pfquj`fpol`bwjlm#bmg#lewfmnfbpvqjmdbmg#jw#jpsbsfqab`hubovfp#le\x0e\t?wjwof=>#tjmglt-gfwfqnjmffq%rvlw8#sobzfg#azbmg#fbqoz?,`fmwfq=eqln#wkjpwkf#wkqffsltfq#bmgle#%rvlw8jmmfqKWNO?b#kqfe>!z9jmojmf8@kvq`k#lewkf#fufmwufqz#kjdkleej`jbo#.kfjdkw9#`lmwfmw>!,`dj.ajm,wl#`qfbwfbeqjhbbmpfpsfqbmwleqbm/Kbjpobwujf)Mvojfwvuj)_(`f)Mwjmb(af)Mwjmb\fUh\fT{\fTN\n{I\np@\x04Fr\vBl\bQ\x7f\tA{\vUm\x05Gx\tA{\x01yp\x06YA\0zX\bTV\bWl\bUd\x04BM\vB{\npV\v@x\x04B\\\np@\x04Db\x04Gz\tal\npa\tfM\tuD\bV~\x04mx\vQ}\ndS\tp\\\bVK\bS]\bU|\x05oD\tkV\ved\vHR\nb~\x04M`\nJp\x05oD\x04|Q\nLP\x04Sw\bTl\nAI\nxC\bWt\tBq\x05F`\x04Cm\vLm\tKx\t}t\bPv\ny\\\naB\tV\x7f\nZd\x04XU\x04li\tfr\ti@\tBH\x04BD\x04BV\t`V\n[]\tp_\tTn\n~A\nxR\tuD\t`{\bV@\tTn\tHK\tAJ\vxs\x04Zf\nqI\x04Zf\vBM\v|j\t}t\bSM\nmC\vQ}pfquj`jlpbqw/A`volbqdfmwjmbabq`folmb`vborvjfqsvaoj`bglsqlgv`wlpslo/Awj`bqfpsvfpwbtjhjsfgjbpjdvjfmwfa/Vprvfgb`lnvmjgbgpfdvqjgbgsqjm`jsbosqfdvmwbp`lmwfmjglqfpslmgfqufmfyvfobsqlaofnbpgj`jfnaqfqfob`j/_mmlujfnaqfpjnjobqfpsqlzf`wlpsqldqbnbpjmpwjwvwlb`wjujgbgfm`vfmwqbf`lmln/Abjn/Mdfmfp`lmwb`wbqgfp`bqdbqmf`fpbqjlbwfm`j/_mwfo/Eelml`lnjpj/_m`bm`jlmfp`bsb`jgbgfm`lmwqbqbm/Mojpjpebulqjwlpw/Eqnjmlpsqlujm`jbfwjrvfwbpfofnfmwlpevm`jlmfpqfpvowbgl`bq/M`wfqsqlsjfgbgsqjm`jsjlmf`fpjgbgnvmj`jsbo`qfb`j/_mgfp`bqdbpsqfpfm`jb`lnfq`jbolsjmjlmfpfifq`j`jlfgjwlqjbopbobnbm`bdlmy/Mofygl`vnfmwlsfo/A`vobqf`jfmwfpdfmfqbofpwbqqbdlmbsq/M`wj`bmlufgbgfpsqlsvfpwbsb`jfmwfpw/E`mj`bplaifwjulp`lmwb`wlp\fHB\fIk\fHn\fH^\fHS\fHc\fHU\fId\fHn\fH{\fHC\fHR\fHT\fHR\fHI\fHc\fHY\fHn\fH\\\fHU\fIk\fHy\fIg\fHd\fHy\fIm\fHw\fH\\\fHU\fHR\fH@\fHR\fHJ\fHy\fHU\fHR\fHT\fHA\fIl\fHU\fIm\fHc\fH\\\fHU\fIl\fHB\fId\fHn\fHJ\fHS\fHD\fH@\fHR\fHHgjsolgl`p\fHT\fHB\fHC\fH\\\fIn\fHF\fHD\fHR\fHB\fHF\fHH\fHR\fHG\fHS\fH\\\fHx\fHT\fHH\fHH\fH\\\fHU\fH^\fIg\fH{\fHU\fIm\fHj\fH@\fHR\fH\\\fHJ\fIk\fHZ\fHU\fIm\fHd\fHz\fIk\fH^\fHC\fHJ\fHS\fHy\fHR\fHB\fHY\fIk\fH@\fHH\fIl\fHD\fH@\fIl\fHv\fHB\fI`\fHH\fHT\fHR\fH^\fH^\fIk\fHz\fHp\fIe\fH@\fHB\fHJ\fHJ\fHH\fHI\fHR\fHD\fHU\fIl\fHZ\fHU\fH\\\fHi\fH^\fH{\fHy\fHA\fIl\fHD\fH{\fH\\\fHF\fHR\fHT\fH\\\fHR\fHH\fHy\fHS\fHc\fHe\fHT\fIk\fH{\fHC\fIl\fHU\fIn\fHm\fHj\fH{\fIk\fHs\fIl\fHB\fHz\fIg\fHp\fHy\fHR\fH\\\fHi\fHA\fIl\fH{\fHC\fIk\fHH\fIm\fHB\fHY\fIg\fHs\fHJ\fIk\fHn\fHi\fH{\fH\\\fH|\fHT\fIk\fHB\fIk\fH^\fH^\fH{\fHR\fHU\fHR\fH^\fHf\fHF\fH\\\fHv\fHR\fH\\\fH|\fHT\fHR\fHJ\fIk\fH\\\fHp\fHS\fHT\fHJ\fHS\fH^\fH@\fHn\fHJ\fH@\fHD\fHR\fHU\fIn\fHn\fH^\fHR\fHz\fHp\fIl\fHH\fH@\fHs\fHD\fHB\fHS\fH^\fHk\fHT\fIk\fHj\fHD\fIk\fHD\fHC\fHR\fHy\fIm\fH^\fH^\fIe\fH{\fHA\fHR\fH{\fH\\\fIk\fH^\fHp\fH{\fHU\fH\\\fHR\fHB\fH^\fH{\fIk\fHF\fIk\fHp\fHU\fHR\fHI\fHk\fHT\fIl\fHT\fHU\fIl\fHy\fH^\fHR\fHL\fIl\fHy\fHU\fHR\fHm\fHJ\fIn\fH\\\fHH\fHU\fHH\fHT\fHR\fHH\fHC\fHR\fHJ\fHj\fHC\fHR\fHF\fHR\fHy\fHy\fI`\fHD\fHZ\fHR\fHB\fHJ\fIk\fHz\fHC\fHU\fIl\fH\\\fHR\fHC\fHz\fIm\fHJ\fH^\fH{\fIl`bwfdlqjfpf{sfqjfm`f?,wjwof=\x0e\t@lszqjdkw#ibubp`qjsw`lmgjwjlmpfufqzwkjmd?s#`obpp>!wf`kmloldzab`hdqlvmg?b#`obpp>!nbmbdfnfmw%`lsz8#132ibubP`qjsw`kbqb`wfqpaqfbg`qvnawkfnpfoufpklqjylmwbodlufqmnfmw@bojelqmjbb`wjujwjfpgjp`lufqfgMbujdbwjlmwqbmpjwjlm`lmmf`wjlmmbujdbwjlmbssfbqbm`f?,wjwof=?n`kf`hal{!#wf`kmjrvfpsqlwf`wjlmbssbqfmwozbp#tfoo#bpvmw$/#$VB.qfplovwjlmlsfqbwjlmpwfofujpjlmwqbmpobwfgTbpkjmdwlmmbujdbwlq-#>#tjmglt-jnsqfppjlm%ow8aq%dw8ojwfqbwvqfslsvobwjlmad`lolq>! fpsf`jbooz#`lmwfmw>!sqlgv`wjlmmftpofwwfqsqlsfqwjfpgfejmjwjlmofbgfqpkjsWf`kmloldzSbqojbnfmw`lnsbqjplmvo#`obpp>!-jmgf{Le+!`lm`ovpjlmgjp`vppjlm`lnslmfmwpajloldj`boQfulovwjlm\\`lmwbjmfqvmgfqpwllgmlp`qjsw=?sfqnjppjlmfb`k#lwkfqbwnlpskfqf#lmel`vp>!?elqn#jg>!sql`fppjmdwkjp-ubovfdfmfqbwjlm@lmefqfm`fpvapfrvfmwtfoo.hmltmubqjbwjlmpqfsvwbwjlmskfmlnfmlmgjp`jsojmfoldl-smd!#+gl`vnfmw/alvmgbqjfpf{sqfppjlmpfwwofnfmwAb`hdqlvmglvw#le#wkffmwfqsqjpf+!kwwsp9!#vmfp`bsf+!sbpptlqg!#gfnl`qbwj`?b#kqfe>!,tqbssfq!=\tnfnafqpkjsojmdvjpwj`s{8sbggjmdskjolplskzbppjpwbm`fvmjufqpjwzeb`jojwjfpqf`ldmjyfgsqfefqfm`fje#+wzsflenbjmwbjmfgul`bavobqzkzslwkfpjp-pvanjw+*8%bns8maps8bmmlwbwjlmafkjmg#wkfElvmgbwjlmsvaojpkfq!bppvnswjlmjmwqlgv`fg`lqqvswjlmp`jfmwjpwpf{soj`jwozjmpwfbg#legjnfmpjlmp#lm@oj`h>!`lmpjgfqfggfsbqwnfmwl``vsbwjlmpllm#bewfqjmufpwnfmwsqlmlvm`fgjgfmwjejfgf{sfqjnfmwNbmbdfnfmwdfldqbskj`!#kfjdkw>!ojmh#qfo>!-qfsob`f+,gfsqfppjlm`lmefqfm`fsvmjpknfmwfojnjmbwfgqfpjpwbm`fbgbswbwjlmlsslpjwjlmtfoo#hmltmpvssofnfmwgfwfqnjmfgk2#`obpp>!3s{8nbqdjmnf`kbmj`bopwbwjpwj`p`fofaqbwfgDlufqmnfmw\t\tGvqjmd#wgfufolsfqpbqwjej`jbofrvjubofmwlqjdjmbwfg@lnnjppjlmbwwb`knfmw?psbm#jg>!wkfqf#tfqfMfgfqobmgpafzlmg#wkfqfdjpwfqfgilvqmbojpweqfrvfmwozboo#le#wkfobmd>!fm!#?,pwzof=\x0e\tbaplovwf8#pvsslqwjmdf{wqfnfoz#nbjmpwqfbn?,pwqlmd=#slsvobqjwzfnsolznfmw?,wbaof=\x0e\t#`lopsbm>!?,elqn=\t##`lmufqpjlmbalvw#wkf#?,s=?,gju=jmwfdqbwfg!#obmd>!fmSlqwvdvfpfpvapwjwvwfjmgjujgvbojnslppjaofnvowjnfgjbbonlpw#boos{#plojg# bsbqw#eqlnpvaif`w#wljm#Fmdojpk`qjwj`jyfgf{`fsw#elqdvjgfojmfplqjdjmboozqfnbqhbaofwkf#pf`lmgk1#`obpp>!?b#wjwof>!+jm`ovgjmdsbqbnfwfqpsqlkjajwfg>#!kwws9,,gj`wjlmbqzsfq`fswjlmqfulovwjlmelvmgbwjlms{8kfjdkw9pv``fppevopvsslqwfqpnjoofmmjvnkjp#ebwkfqwkf#%rvlw8ml.qfsfbw8`lnnfq`jbojmgvpwqjbofm`lvqbdfgbnlvmw#le#vmleej`jbofeej`jfm`zQfefqfm`fp`llqgjmbwfgjp`objnfqf{sfgjwjlmgfufolsjmd`bo`vobwfgpjnsojejfgofdjwjnbwfpvapwqjmd+3!#`obpp>!`lnsofwfozjoovpwqbwfejuf#zfbqpjmpwqvnfmwSvaojpkjmd2!#`obpp>!spz`kloldz`lmejgfm`fmvnafq#le#bapfm`f#leel`vpfg#lmiljmfg#wkfpwqv`wvqfpsqfujlvpoz=?,jeqbnf=lm`f#bdbjmavw#qbwkfqjnnjdqbmwple#`lvqpf/b#dqlvs#leOjwfqbwvqfVmojhf#wkf?,b=%maps8\tevm`wjlm#jw#tbp#wkf@lmufmwjlmbvwlnlajofSqlwfpwbmwbddqfppjufbewfq#wkf#Pjnjobqoz/!#,=?,gju=`loof`wjlm\x0e\tevm`wjlmujpjajojwzwkf#vpf#leulovmwffqpbwwqb`wjlmvmgfq#wkf#wkqfbwfmfg)?"X@GBWBXjnslqwbm`fjm#dfmfqbowkf#obwwfq?,elqn=\t?,-jmgf{Le+$j#>#38#j#?gjeefqfm`fgfulwfg#wlwqbgjwjlmppfbq`k#elqvowjnbwfozwlvqmbnfmwbwwqjavwfppl.`boofg#~\t?,pwzof=fubovbwjlmfnskbpjyfgb``fppjaof?,pf`wjlm=pv``fppjlmbolmd#tjwkNfbmtkjof/jmgvpwqjfp?,b=?aq#,=kbp#af`lnfbpsf`wp#leWfofujpjlmpveej`jfmwabphfwabooalwk#pjgfp`lmwjmvjmdbm#bqwj`of?jnd#bow>!bgufmwvqfpkjp#nlwkfqnbm`kfpwfqsqjm`jsofpsbqwj`vobq`lnnfmwbqzfeef`wp#legf`jgfg#wl!=?pwqlmd=svaojpkfqpIlvqmbo#legjeej`vowzeb`jojwbwfb``fswbaofpwzof-`pp!\nevm`wjlm#jmmlubwjlm=@lszqjdkwpjwvbwjlmptlvog#kbufavpjmfppfpGj`wjlmbqzpwbwfnfmwplewfm#vpfgsfqpjpwfmwjm#Ibmvbqz`lnsqjpjmd?,wjwof=\t\ngjsolnbwj``lmwbjmjmdsfqelqnjmdf{wfmpjlmpnbz#mlw#af`lm`fsw#le#lm`oj`h>!Jw#jp#boplejmbm`jbo#nbhjmd#wkfOv{fnalvqdbggjwjlmbobqf#`boofgfmdbdfg#jm!p`qjsw!*8avw#jw#tbpfof`wqlmj`lmpvanjw>!\t?"..#Fmg#fof`wqj`boleej`jboozpvddfpwjlmwls#le#wkfvmojhf#wkfBvpwqbojbmLqjdjmboozqfefqfm`fp\t?,kfbg=\x0e\tqf`ldmjpfgjmjwjbojyfojnjwfg#wlBof{bmgqjbqfwjqfnfmwBgufmwvqfpelvq#zfbqp\t\t%ow8"..#jm`qfbpjmdgf`lqbwjlmk0#`obpp>!lqjdjmp#lelaojdbwjlmqfdvobwjlm`obppjejfg+evm`wjlm+bgubmwbdfpafjmd#wkf#kjpwlqjbmp?abpf#kqfeqfsfbwfgoztjoojmd#wl`lnsbqbaofgfpjdmbwfgmlnjmbwjlmevm`wjlmbojmpjgf#wkfqfufobwjlmfmg#le#wkfp#elq#wkf#bvwklqjyfgqfevpfg#wlwbhf#sob`fbvwlmlnlvp`lnsqlnjpfslojwj`bo#qfpwbvqbmwwtl#le#wkfEfaqvbqz#1rvbojwz#leptelaif`w-vmgfqpwbmgmfbqoz#bootqjwwfm#azjmwfqujftp!#tjgwk>!2tjwkgqbtboeolbw9ofewjp#vpvbooz`bmgjgbwfpmftpsbsfqpnzpwfqjlvpGfsbqwnfmwafpw#hmltmsbqojbnfmwpvssqfppfg`lmufmjfmwqfnfnafqfggjeefqfmw#pzpwfnbwj`kbp#ofg#wlsqlsbdbmgb`lmwqloofgjmeovfm`fp`fqfnlmjbosql`objnfgSqlwf`wjlmoj#`obpp>!P`jfmwjej``obpp>!ml.wqbgfnbqhpnlqf#wkbm#tjgfpsqfbgOjafqbwjlmwllh#sob`fgbz#le#wkfbp#olmd#bpjnsqjplmfgBggjwjlmbo\t?kfbg=\t?nObalqbwlqzMlufnafq#1f{`fswjlmpJmgvpwqjboubqjfwz#leeolbw9#ofeGvqjmd#wkfbppfppnfmwkbuf#affm#gfbop#tjwkPwbwjpwj`pl``vqqfm`f,vo=?,gju=`ofbqej{!=wkf#svaoj`nbmz#zfbqptkj`k#tfqflufq#wjnf/pzmlmznlvp`lmwfmw!=\tsqfpvnbaozkjp#ebnjozvpfqBdfmw-vmf{sf`wfgjm`ovgjmd#`kboofmdfgb#njmlqjwzvmgfejmfg!afolmdp#wlwbhfm#eqlnjm#L`wlafqslpjwjlm9#pbjg#wl#afqfojdjlvp#Efgfqbwjlm#qltpsbm>!lmoz#b#eftnfbmw#wkbwofg#wl#wkf..=\x0e\t?gju#?ejfogpfw=Bq`kajpkls#`obpp>!mlafjmd#vpfgbssqlb`kfpsqjujofdfpmlp`qjsw=\tqfpvowp#jmnbz#af#wkfFbpwfq#fddnf`kbmjpnpqfbplmbaofSlsvobwjlm@loof`wjlmpfof`wfg!=mlp`qjsw=\x0e,jmgf{-sksbqqjubo#le.ippgh$**8nbmbdfg#wljm`lnsofwf`bpvbowjfp`lnsofwjlm@kqjpwjbmpPfswfnafq#bqjwknfwj`sql`fgvqfpnjdkw#kbufSqlgv`wjlmjw#bssfbqpSkjolplskzeqjfmgpkjsofbgjmd#wldjujmd#wkfwltbqg#wkfdvbqbmwffggl`vnfmwfg`lolq9 333ujgfl#dbnf`lnnjppjlmqfeof`wjmd`kbmdf#wkfbppl`jbwfgpbmp.pfqjelmhfzsqfpp8#sbggjmd9Kf#tbp#wkfvmgfqozjmdwzsj`booz#/#bmg#wkf#pq`Fofnfmwpv``fppjufpjm`f#wkf#pklvog#af#mfwtlqhjmdb``lvmwjmdvpf#le#wkfoltfq#wkbmpkltp#wkbw?,psbm=\t\n\n`lnsobjmwp`lmwjmvlvprvbmwjwjfpbpwqlmlnfqkf#gjg#mlwgvf#wl#jwpbssojfg#wlbm#bufqbdffeelqwp#wlwkf#evwvqfbwwfnsw#wlWkfqfelqf/`bsbajojwzQfsvaoj`bmtbp#elqnfgFof`wqlmj`hjolnfwfqp`kboofmdfpsvaojpkjmdwkf#elqnfqjmgjdfmlvpgjqf`wjlmppvapjgjbqz`lmpsjqb`zgfwbjop#lebmg#jm#wkfbeelqgbaofpvapwbm`fpqfbplm#elq`lmufmwjlmjwfnwzsf>!baplovwfozpvsslpfgozqfnbjmfg#bbwwqb`wjufwqbufoojmdpfsbqbwfozel`vpfp#lmfofnfmwbqzbssoj`baofelvmg#wkbwpwzofpkffwnbmvp`qjswpwbmgp#elq#ml.qfsfbw+plnfwjnfp@lnnfq`jbojm#Bnfqj`bvmgfqwbhfmrvbqwfq#lebm#f{bnsofsfqplmboozjmgf{-sks<?,avwwlm=\tsfq`fmwbdfafpw.hmltm`qfbwjmd#b!#gjq>!owqOjfvwfmbmw\t?gju#jg>!wkfz#tlvogbajojwz#lenbgf#vs#lemlwfg#wkbw`ofbq#wkbwbqdvf#wkbwwl#bmlwkfq`kjogqfm$psvqslpf#leelqnvobwfgabpfg#vslmwkf#qfdjlmpvaif`w#lesbppfmdfqpslppfppjlm-\t\tJm#wkf#Afelqf#wkfbewfqtbqgp`vqqfmwoz#b`qlpp#wkfp`jfmwjej``lnnvmjwz-`bsjwbojpnjm#Dfqnbmzqjdkw.tjmdwkf#pzpwfnPl`jfwz#leslojwj`jbmgjqf`wjlm9tfmw#lm#wlqfnlubo#le#Mft#Zlqh#bsbqwnfmwpjmgj`bwjlmgvqjmd#wkfvmofpp#wkfkjpwlqj`bokbg#affm#bgfejmjwjufjmdqfgjfmwbwwfmgbm`f@fmwfq#elqsqlnjmfm`fqfbgzPwbwfpwqbwfdjfpavw#jm#wkfbp#sbqw#le`lmpwjwvwf`objn#wkbwobalqbwlqz`lnsbwjaofebjovqf#le/#pv`k#bp#afdbm#tjwkvpjmd#wkf#wl#sqlujgfefbwvqf#leeqln#tkj`k,!#`obpp>!dfloldj`bopfufqbo#legfojafqbwfjnslqwbmw#klogp#wkbwjmd%rvlw8#ubojdm>wlswkf#Dfqnbmlvwpjgf#lemfdlwjbwfgkjp#`bqffqpfsbqbwjlmjg>!pfbq`ktbp#`boofgwkf#elvqwkqf`qfbwjlmlwkfq#wkbmsqfufmwjlmtkjof#wkf#fgv`bwjlm/`lmmf`wjmdb``vqbwfoztfqf#avjowtbp#hjoofgbdqffnfmwpnv`k#nlqf#Gvf#wl#wkftjgwk9#233plnf#lwkfqHjmdgln#lewkf#fmwjqfebnlvp#elqwl#`lmmf`wlaif`wjufpwkf#Eqfm`ksflsof#bmgefbwvqfg!=jp#pbjg#wlpwqv`wvqboqfefqfmgvnnlpw#lewfmb#pfsbqbwf.=\t?gju#jg#Leej`jbo#tlqogtjgf-bqjb.obafowkf#sobmfwbmg#jw#tbpg!#ubovf>!ollhjmd#bwafmfej`jbobqf#jm#wkfnlmjwlqjmdqfslqwfgozwkf#nlgfqmtlqhjmd#lmbooltfg#wltkfqf#wkf#jmmlubwjuf?,b=?,gju=plvmgwqb`hpfbq`kElqnwfmg#wl#afjmsvw#jg>!lsfmjmd#leqfpwqj`wfgbglswfg#azbggqfppjmdwkfloldjbmnfwklgp#leubqjbmw#le@kqjpwjbm#ufqz#obqdfbvwlnlwjufaz#ebq#wkfqbmdf#eqlnsvqpvjw#leeloolt#wkfaqlvdkw#wljm#Fmdobmgbdqff#wkbwb``vpfg#le`lnfp#eqlnsqfufmwjmdgju#pwzof>kjp#lq#kfqwqfnfmglvpeqffgln#le`lm`fqmjmd3#2fn#2fn8Abphfwaboo,pwzof-`ppbm#fbqojfqfufm#bewfq,!#wjwof>!-`ln,jmgf{wbhjmd#wkfsjwwpavqdk`lmwfmw!=\x0e?p`qjsw=+ewvqmfg#lvwkbujmd#wkf?,psbm=\x0e\t#l``bpjlmboaf`bvpf#jwpwbqwfg#wlskzpj`booz=?,gju=\t##`qfbwfg#az@vqqfmwoz/#ad`lolq>!wbajmgf{>!gjpbpwqlvpBmbozwj`p#bopl#kbp#b=?gju#jg>!?,pwzof=\t?`boofg#elqpjmdfq#bmg-pq`#>#!,,ujlobwjlmpwkjp#sljmw`lmpwbmwozjp#ol`bwfgqf`lqgjmdpg#eqln#wkfmfgfqobmgpslqwvdv/Fp;N;};D;u;F5m4K4]4_7`gfpbqqlool`lnfmwbqjlfgv`b`j/_mpfswjfnaqfqfdjpwqbglgjqf``j/_mvaj`b`j/_msvaoj`jgbgqfpsvfpwbpqfpvowbglpjnslqwbmwfqfpfqubglpbqw/A`volpgjefqfmwfppjdvjfmwfpqfs/Vaoj`bpjwvb`j/_mnjmjpwfqjlsqjub`jgbggjqf`wlqjlelqnb`j/_mslaob`j/_msqfpjgfmwf`lmw','fmjglpb``fplqjlpwf`kmlqbwjsfqplmbofp`bwfdlq/Abfpsf`jbofpgjpslmjaofb`wvbojgbgqfefqfm`jbuboobglojgajaojlwf`bqfob`jlmfp`bofmgbqjlslo/Awj`bpbmwfqjlqfpgl`vnfmwlpmbwvqbofybnbwfqjbofpgjefqfm`jbf`lm/_nj`bwqbmpslqwfqlgq/Advfysbqwj`jsbqfm`vfmwqbmgjp`vpj/_mfpwqv`wvqbevmgb`j/_meqf`vfmwfpsfqnbmfmwfwlwbonfmwf<P<R<Z<Q<R<]=o<X<Y=n<P<R<Z<Y=n<^=l<Y<P=c=n<\\<V<Z<Y=k=n<R<]=g<]<R<W<Y<Y<R=k<Y<Q=`=a=n<R<_<R<V<R<_<X<\\<S<R=m<W<Y<^=m<Y<_<R=m<\\<U=n<Y=k<Y=l<Y<[<P<R<_=o=n=m<\\<U=n<\\<Z<T<[<Q<T<P<Y<Z<X=o<]=o<X=o=n<s<R<T=m<V<[<X<Y=m=`<^<T<X<Y<R=m<^=c<[<T<Q=o<Z<Q<R=m<^<R<Y<U<W=b<X<Y<U<S<R=l<Q<R<P<Q<R<_<R<X<Y=n<Y<U=m<^<R<T=i<S=l<\\<^<\\=n<\\<V<R<U<P<Y=m=n<R<T<P<Y<Y=n<Z<T<[<Q=`<R<X<Q<R<U<W=o=k=d<Y<S<Y=l<Y<X=k<\\=m=n<T=k<\\=m=n=`=l<\\<]<R=n<Q<R<^=g=i<S=l<\\<^<R=m<R<]<R<U<S<R=n<R<P<P<Y<Q<Y<Y=k<T=m<W<Y<Q<R<^=g<Y=o=m<W=o<_<R<V<R<W<R<Q<\\<[<\\<X=n<\\<V<R<Y=n<R<_<X<\\<S<R=k=n<T<s<R=m<W<Y=n<\\<V<T<Y<Q<R<^=g<U=m=n<R<T=n=n<\\<V<T=i=m=l<\\<[=o<M<\\<Q<V=n=h<R=l=o<P<v<R<_<X<\\<V<Q<T<_<T=m<W<R<^<\\<Q<\\=d<Y<U<Q<\\<U=n<T=m<^<R<T<P=m<^=c<[=`<W=b<]<R<U=k<\\=m=n<R=m=l<Y<X<T<v=l<R<P<Y<H<R=l=o<P=l=g<Q<V<Y=m=n<\\<W<T<S<R<T=m<V=n=g=m=c=k<P<Y=m=c=j=j<Y<Q=n=l=n=l=o<X<\\=m<\\<P=g=i=l=g<Q<V<\\<q<R<^=g<U=k<\\=m<R<^<P<Y=m=n<\\=h<T<W=`<P<P<\\=l=n<\\=m=n=l<\\<Q<P<Y=m=n<Y=n<Y<V=m=n<Q<\\=d<T=i<P<T<Q=o=n<T<P<Y<Q<T<T<P<Y=b=n<Q<R<P<Y=l<_<R=l<R<X=m<\\<P<R<P=a=n<R<P=o<V<R<Q=j<Y=m<^<R<Y<P<V<\\<V<R<U<|=l=i<T<^5i5j4F4C5e4I4]4_4K5h4]4_4K5h4E4K5h4U4K5i5o4F4D5k4K4D4]4K5i4@4K5h5f5d5i4K5h4Y5d4]4@4C5f4C4E4K5h4U4Z5d4I4Z4K5m4E4K5h5n4_5i4K5h4U4K4D4F4A5i5f5h5i5h5m4K4F5i5h4F5n5e4F4U4C5f5h4K5h4X4U4]4O4B4D4K4]4F4[5d5f4]4U5h5f5o5i4I4]5m4K5n4[5h4D4K4F4K5h5h4V4E4F4]4F5f4D4K5h5j4K4_4K5h4X5f4B5i5j4F4C5f4K5h4U4]4D4K5h5n4Y4Y4K5m5h4K5i4U5h5f5k4K4F4A4C5f4G4K5h5h5k5i4K5h4U5i5h5i5o4F4D4E5f5i5o5j5o4K5h4[5m5h5m5f4C5f5d4I4C4K4]4E4F4K4]5f4B4K5h4Y4A4E4F4_4@5f5h4K5h5d5n4F4U5j4C5i4K5i4C5f5j4E4F4Y5i5f5i4O4]4X5f5m4K5h4\\5f5j4U4]4D5f4E4D5d4K4D4E4O5h4U4K4D4K5h4_5m4]5i4X4K5o5h4F4U4K5h5e4K5h4O5d5h4K5h4_5j4E4@4K5i4U4E4K5h4Y4A5m4K5h4C5f5j5o5h5i4K4F4K5h4B4K4Y4K5h5i5h5m4O4U4Z4K4M5o4F4K4D4E4K5h4B5f4]4]4_4K4J5h4K5h5n5h4D4K5h4O4C4D5i5n4K4[4U5i4]4K4_5h5i5j4[5n4E4K5h5o4F4D4K5h4]4@5h4K4X4F4]5o4K5h5n4C5i5f4U4[5f5opAzWbdMbnf+-isd!#bow>!2s{#plojg# -dje!#bow>!wqbmpsbqfmwjmelqnbwjlmbssoj`bwjlm!#lm`oj`h>!fpwbaojpkfgbgufqwjpjmd-smd!#bow>!fmujqlmnfmwsfqelqnbm`fbssqlsqjbwf%bns8ngbpk8jnnfgjbwfoz?,pwqlmd=?,qbwkfq#wkbmwfnsfqbwvqfgfufolsnfmw`lnsfwjwjlmsob`fklogfqujpjajojwz9`lszqjdkw!=3!#kfjdkw>!fufm#wklvdkqfsob`fnfmwgfpwjmbwjlm@lqslqbwjlm?vo#`obpp>!Bppl`jbwjlmjmgjujgvbopsfqpsf`wjufpfwWjnflvw+vqo+kwws9,,nbwkfnbwj`pnbqdjm.wls9fufmwvbooz#gfp`qjswjlm*#ml.qfsfbw`loof`wjlmp-ISD\x7fwkvna\x7fsbqwj`jsbwf,kfbg=?algzeolbw9ofew8?oj#`obpp>!kvmgqfgp#le\t\tKltfufq/#`lnslpjwjlm`ofbq9alwk8`llsfqbwjlmtjwkjm#wkf#obafo#elq>!alqgfq.wls9Mft#Yfbobmgqf`lnnfmgfgsklwldqbskzjmwfqfpwjmd%ow8pvs%dw8`lmwqlufqpzMfwkfqobmgpbowfqmbwjufnb{ofmdwk>!ptjwyfqobmgGfufolsnfmwfppfmwjbooz\t\tBowklvdk#?,wf{wbqfb=wkvmgfqajqgqfsqfpfmwfg%bns8mgbpk8psf`vobwjlm`lnnvmjwjfpofdjpobwjlmfof`wqlmj`p\t\n?gju#jg>!joovpwqbwfgfmdjmffqjmdwfqqjwlqjfpbvwklqjwjfpgjpwqjavwfg5!#kfjdkw>!pbmp.pfqje8`bsbaof#le#gjpbssfbqfgjmwfqb`wjufollhjmd#elqjw#tlvog#afBedkbmjpwbmtbp#`qfbwfgNbwk-eollq+pvqqlvmgjmd`bm#bopl#aflapfqubwjlmnbjmwfmbm`ffm`lvmwfqfg?k1#`obpp>!nlqf#qf`fmwjw#kbp#affmjmubpjlm#le*-dfwWjnf+*evmgbnfmwboGfpsjwf#wkf!=?gju#jg>!jmpsjqbwjlmf{bnjmbwjlmsqfsbqbwjlmf{sobmbwjlm?jmsvw#jg>!?,b=?,psbm=ufqpjlmp#lejmpwqvnfmwpafelqf#wkf##>#$kwws9,,Gfp`qjswjlmqfobwjufoz#-pvapwqjmd+fb`k#le#wkff{sfqjnfmwpjmeovfmwjbojmwfdqbwjlmnbmz#sflsofgvf#wl#wkf#`lnajmbwjlmgl#mlw#kbufNjggof#Fbpw?mlp`qjsw=?`lszqjdkw!#sfqkbsp#wkfjmpwjwvwjlmjm#Gf`fnafqbqqbmdfnfmwnlpw#ebnlvpsfqplmbojwz`qfbwjlm#leojnjwbwjlmpf{`ovpjufozplufqfjdmwz.`lmwfmw!=\t?wg#`obpp>!vmgfqdqlvmgsbqboofo#wlgl`wqjmf#lel``vsjfg#azwfqnjmloldzQfmbjppbm`fb#mvnafq#lepvsslqw#elqf{solqbwjlmqf`ldmjwjlmsqfgf`fpplq?jnd#pq`>!,?k2#`obpp>!svaoj`bwjlmnbz#bopl#afpsf`jbojyfg?,ejfogpfw=sqldqfppjufnjoojlmp#lepwbwfp#wkbwfmelq`fnfmwbqlvmg#wkf#lmf#bmlwkfq-sbqfmwMlgfbdqj`vowvqfBowfqmbwjufqfpfbq`kfqpwltbqgp#wkfNlpw#le#wkfnbmz#lwkfq#+fpsf`jbooz?wg#tjgwk>!8tjgwk9233&jmgfsfmgfmw?k0#`obpp>!#lm`kbmdf>!*-bgg@obpp+jmwfqb`wjlmLmf#le#wkf#gbvdkwfq#leb``fpplqjfpaqbm`kfp#le\x0e\t?gju#jg>!wkf#obqdfpwgf`obqbwjlmqfdvobwjlmpJmelqnbwjlmwqbmpobwjlmgl`vnfmwbqzjm#lqgfq#wl!=\t?kfbg=\t?!#kfjdkw>!2b`qlpp#wkf#lqjfmwbwjlm*8?,p`qjsw=jnsofnfmwfg`bm#af#pffmwkfqf#tbp#bgfnlmpwqbwf`lmwbjmfq!=`lmmf`wjlmpwkf#Aqjwjpktbp#tqjwwfm"jnslqwbmw8s{8#nbqdjm.elooltfg#azbajojwz#wl#`lnsoj`bwfggvqjmd#wkf#jnnjdqbwjlmbopl#`boofg?k7#`obpp>!gjpwjm`wjlmqfsob`fg#azdlufqmnfmwpol`bwjlm#lejm#Mlufnafqtkfwkfq#wkf?,s=\t?,gju=b`rvjpjwjlm`boofg#wkf#sfqpf`vwjlmgfpjdmbwjlmxelmw.pjyf9bssfbqfg#jmjmufpwjdbwff{sfqjfm`fgnlpw#ojhfoztjgfoz#vpfggjp`vppjlmpsqfpfm`f#le#+gl`vnfmw-f{wfmpjufozJw#kbp#affmjw#glfp#mlw`lmwqbqz#wljmkbajwbmwpjnsqlufnfmwp`klobqpkjs`lmpvnswjlmjmpwqv`wjlmelq#f{bnsoflmf#lq#nlqfs{8#sbggjmdwkf#`vqqfmwb#pfqjfp#lebqf#vpvboozqlof#jm#wkfsqfujlvpoz#gfqjubwjufpfujgfm`f#lef{sfqjfm`fp`lolqp`kfnfpwbwfg#wkbw`fqwjej`bwf?,b=?,gju=\t#pfof`wfg>!kjdk#p`klloqfpslmpf#wl`lnelqwbaofbglswjlm#lewkqff#zfbqpwkf#`lvmwqzjm#Efaqvbqzpl#wkbw#wkfsflsof#tkl#sqlujgfg#az?sbqbn#mbnfbeef`wfg#azjm#wfqnp#lebssljmwnfmwJPL.;;6:.2!tbp#alqm#jmkjpwlqj`bo#qfdbqgfg#bpnfbpvqfnfmwjp#abpfg#lm#bmg#lwkfq#9#evm`wjlm+pjdmjej`bmw`fofaqbwjlmwqbmpnjwwfg,ip,irvfqz-jp#hmltm#bpwkflqfwj`bo#wbajmgf{>!jw#`lvog#af?mlp`qjsw=\tkbujmd#affm\x0e\t?kfbg=\x0e\t?#%rvlw8Wkf#`lnsjobwjlmkf#kbg#affmsqlgv`fg#azskjolplskfq`lmpwqv`wfgjmwfmgfg#wlbnlmd#lwkfq`lnsbqfg#wlwl#pbz#wkbwFmdjmffqjmdb#gjeefqfmwqfefqqfg#wlgjeefqfm`fpafojfe#wkbwsklwldqbskpjgfmwjezjmdKjpwlqz#le#Qfsvaoj`#lemf`fppbqjozsqlabajojwzwf`kmj`boozofbujmd#wkfpsf`wb`vobqeqb`wjlm#lefof`wqj`jwzkfbg#le#wkfqfpwbvqbmwpsbqwmfqpkjsfnskbpjp#lmnlpw#qf`fmwpkbqf#tjwk#pbzjmd#wkbwejoofg#tjwkgfpjdmfg#wljw#jp#lewfm!=?,jeqbnf=bp#elooltp9nfqdfg#tjwkwkqlvdk#wkf`lnnfq`jbo#sljmwfg#lvwlsslqwvmjwzujft#le#wkfqfrvjqfnfmwgjujpjlm#lesqldqbnnjmdkf#qf`fjufgpfwJmwfqubo!=?,psbm=?,jm#Mft#Zlqhbggjwjlmbo#`lnsqfppjlm\t\t?gju#jg>!jm`lqslqbwf8?,p`qjsw=?bwwb`kFufmwaf`bnf#wkf#!#wbqdfw>!\\`bqqjfg#lvwPlnf#le#wkfp`jfm`f#bmgwkf#wjnf#le@lmwbjmfq!=nbjmwbjmjmd@kqjpwlskfqNv`k#le#wkftqjwjmdp#le!#kfjdkw>!1pjyf#le#wkfufqpjlm#le#nj{wvqf#le#afwtffm#wkfF{bnsofp#lefgv`bwjlmbo`lnsfwjwjuf#lmpvanjw>!gjqf`wlq#legjpwjm`wjuf,GWG#[KWNO#qfobwjmd#wlwfmgfm`z#wlsqlujm`f#letkj`k#tlvoggfpsjwf#wkfp`jfmwjej`#ofdjpobwvqf-jmmfqKWNO#boofdbwjlmpBdqj`vowvqftbp#vpfg#jmbssqlb`k#wljmwfoojdfmwzfbqp#obwfq/pbmp.pfqjegfwfqnjmjmdSfqelqnbm`fbssfbqbm`fp/#tkj`k#jp#elvmgbwjlmpbaaqfujbwfgkjdkfq#wkbmp#eqln#wkf#jmgjujgvbo#`lnslpfg#lepvsslpfg#wl`objnp#wkbwbwwqjavwjlmelmw.pjyf92fofnfmwp#leKjpwlqj`bo#kjp#aqlwkfqbw#wkf#wjnfbmmjufqpbqzdlufqmfg#azqfobwfg#wl#vowjnbwfoz#jmmlubwjlmpjw#jp#pwjoo`bm#lmoz#afgfejmjwjlmpwlDNWPwqjmdB#mvnafq#lejnd#`obpp>!Fufmwvbooz/tbp#`kbmdfgl``vqqfg#jmmfjdkalqjmdgjpwjmdvjpktkfm#kf#tbpjmwqlgv`jmdwfqqfpwqjboNbmz#le#wkfbqdvfp#wkbwbm#Bnfqj`bm`lmrvfpw#letjgfpsqfbg#tfqf#hjoofgp`qffm#bmg#Jm#lqgfq#wlf{sf`wfg#wlgfp`fmgbmwpbqf#ol`bwfgofdjpobwjufdfmfqbwjlmp#ab`hdqlvmgnlpw#sflsofzfbqp#bewfqwkfqf#jp#mlwkf#kjdkfpweqfrvfmwoz#wkfz#gl#mlwbqdvfg#wkbwpkltfg#wkbwsqfglnjmbmwwkfloldj`boaz#wkf#wjnf`lmpjgfqjmdpklqw.ojufg?,psbm=?,b=`bm#af#vpfgufqz#ojwwoflmf#le#wkf#kbg#boqfbgzjmwfqsqfwfg`lnnvmj`bwfefbwvqfp#ledlufqmnfmw/?,mlp`qjsw=fmwfqfg#wkf!#kfjdkw>!0Jmgfsfmgfmwslsvobwjlmpobqdf.p`bof-#Bowklvdk#vpfg#jm#wkfgfpwqv`wjlmslppjajojwzpwbqwjmd#jmwtl#lq#nlqff{sqfppjlmppvalqgjmbwfobqdfq#wkbmkjpwlqz#bmg?,lswjlm=\x0e\t@lmwjmfmwbofojnjmbwjmdtjoo#mlw#afsqb`wj`f#lejm#eqlmw#lepjwf#le#wkffmpvqf#wkbwwl#`qfbwf#bnjppjppjssjslwfmwjboozlvwpwbmgjmdafwwfq#wkbmtkbw#jp#mltpjwvbwfg#jmnfwb#mbnf>!WqbgjwjlmbopvddfpwjlmpWqbmpobwjlmwkf#elqn#lebwnlpskfqj`jgfloldj`bofmwfqsqjpfp`bo`vobwjmdfbpw#le#wkfqfnmbmwp#lesovdjmpsbdf,jmgf{-sks<qfnbjmfg#jmwqbmpelqnfgKf#tbp#bopltbp#boqfbgzpwbwjpwj`bojm#ebulq#leNjmjpwqz#lenlufnfmw#leelqnvobwjlmjp#qfrvjqfg?ojmh#qfo>!Wkjp#jp#wkf#?b#kqfe>!,slsvobqjyfgjmuloufg#jmbqf#vpfg#wlbmg#pfufqbonbgf#az#wkfpffnp#wl#afojhfoz#wkbwSbofpwjmjbmmbnfg#bewfqjw#kbg#affmnlpw#`lnnlmwl#qfefq#wlavw#wkjp#jp`lmpf`vwjufwfnslqbqjozJm#dfmfqbo/`lmufmwjlmpwbhfp#sob`fpvagjujpjlmwfqqjwlqjbolsfqbwjlmbosfqnbmfmwoztbp#obqdfozlvwaqfbh#lejm#wkf#sbpwelooltjmd#b#{nomp9ld>!=?b#`obpp>!`obpp>!wf{w@lmufqpjlm#nbz#af#vpfgnbmveb`wvqfbewfq#afjmd`ofbqej{!=\trvfpwjlm#letbp#fof`wfgwl#af`lnf#baf`bvpf#le#plnf#sflsofjmpsjqfg#azpv``fppevo#b#wjnf#tkfmnlqf#`lnnlmbnlmdpw#wkfbm#leej`jbotjgwk9233&8wf`kmloldz/tbp#bglswfgwl#hffs#wkfpfwwofnfmwpojuf#ajqwkpjmgf{-kwno!@lmmf`wj`vwbppjdmfg#wl%bns8wjnfp8b``lvmw#elqbojdm>qjdkwwkf#`lnsbmzbotbzp#affmqfwvqmfg#wljmuloufnfmwAf`bvpf#wkfwkjp#sfqjlg!#mbnf>!r!#`lmejmfg#wlb#qfpvow#leubovf>!!#,=jp#b`wvboozFmujqlmnfmw\x0e\t?,kfbg=\x0e\t@lmufqpfoz/=\t?gju#jg>!3!#tjgwk>!2jp#sqlabaozkbuf#af`lnf`lmwqloojmdwkf#sqlaofn`jwjyfmp#leslojwj`jbmpqfb`kfg#wkfbp#fbqoz#bp9mlmf8#lufq?wbaof#`fooubojgjwz#legjqf`woz#wllmnlvpfgltmtkfqf#jw#jptkfm#jw#tbpnfnafqp#le#qfobwjlm#wlb``lnnlgbwfbolmd#tjwk#Jm#wkf#obwfwkf#Fmdojpkgfoj`jlvp!=wkjp#jp#mlwwkf#sqfpfmwje#wkfz#bqfbmg#ejmboozb#nbwwfq#le\x0e\t\n?,gju=\x0e\t\x0e\t?,p`qjsw=ebpwfq#wkbmnbilqjwz#lebewfq#tkj`k`lnsbqbwjufwl#nbjmwbjmjnsqluf#wkfbtbqgfg#wkffq!#`obpp>!eqbnfalqgfqqfpwlqbwjlmjm#wkf#pbnfbmbozpjp#lewkfjq#ejqpwGvqjmd#wkf#`lmwjmfmwbopfrvfm`f#leevm`wjlm+*xelmw.pjyf9#tlqh#lm#wkf?,p`qjsw=\t?afdjmp#tjwkibubp`qjsw9`lmpwjwvfmwtbp#elvmgfgfrvjojaqjvnbppvnf#wkbwjp#djufm#azmffgp#wl#af`llqgjmbwfpwkf#ubqjlvpbqf#sbqw#lelmoz#jm#wkfpf`wjlmp#lejp#b#`lnnlmwkflqjfp#legjp`lufqjfpbppl`jbwjlmfgdf#le#wkfpwqfmdwk#leslpjwjlm#jmsqfpfmw.gbzvmjufqpboozwl#elqn#wkfavw#jmpwfbg`lqslqbwjlmbwwb`kfg#wljp#`lnnlmozqfbplmp#elq#%rvlw8wkf#`bm#af#nbgftbp#baof#wltkj`k#nfbmpavw#gjg#mlwlmNlvpfLufqbp#slppjaoflsfqbwfg#az`lnjmd#eqlnwkf#sqjnbqzbggjwjlm#leelq#pfufqbowqbmpefqqfgb#sfqjlg#lebqf#baof#wlkltfufq/#jwpklvog#kbufnv`k#obqdfq\t\n?,p`qjsw=bglswfg#wkfsqlsfqwz#legjqf`wfg#azfeef`wjufoztbp#aqlvdkw`kjogqfm#leSqldqbnnjmdolmdfq#wkbmnbmvp`qjswptbq#bdbjmpwaz#nfbmp#lebmg#nlpw#lepjnjobq#wl#sqlsqjfwbqzlqjdjmbwjmdsqfpwjdjlvpdqbnnbwj`bof{sfqjfm`f-wl#nbhf#wkfJw#tbp#bopljp#elvmg#jm`lnsfwjwlqpjm#wkf#V-P-qfsob`f#wkfaqlvdkw#wkf`bo`vobwjlmeboo#le#wkfwkf#dfmfqbosqb`wj`boozjm#klmlq#leqfofbpfg#jmqfpjgfmwjbobmg#plnf#lehjmd#le#wkfqfb`wjlm#wl2pw#Fbqo#le`vowvqf#bmgsqjm`jsbooz?,wjwof=\t##wkfz#`bm#afab`h#wl#wkfplnf#le#kjpf{slpvqf#wlbqf#pjnjobqelqn#le#wkfbggEbulqjwf`jwjyfmpkjssbqw#jm#wkfsflsof#tjwkjm#sqb`wj`fwl#`lmwjmvf%bns8njmvp8bssqlufg#az#wkf#ejqpw#booltfg#wkfbmg#elq#wkfevm`wjlmjmdsobzjmd#wkfplovwjlm#wlkfjdkw>!3!#jm#kjp#allhnlqf#wkbm#belooltp#wkf`qfbwfg#wkfsqfpfm`f#jm%maps8?,wg=mbwjlmbojpwwkf#jgfb#leb#`kbqb`wfqtfqf#elq`fg#`obpp>!awmgbzp#le#wkfefbwvqfg#jmpkltjmd#wkfjmwfqfpw#jmjm#sob`f#lewvqm#le#wkfwkf#kfbg#leOlqg#le#wkfslojwj`boozkbp#jwp#ltmFgv`bwjlmbobssqlubo#leplnf#le#wkffb`k#lwkfq/afkbujlq#lebmg#af`bvpfbmg#bmlwkfqbssfbqfg#lmqf`lqgfg#jmaob`h%rvlw8nbz#jm`ovgfwkf#tlqog$p`bm#ofbg#wlqfefqp#wl#balqgfq>!3!#dlufqmnfmw#tjmmjmd#wkfqfpvowfg#jm#tkjof#wkf#Tbpkjmdwlm/wkf#pvaif`w`jwz#jm#wkf=?,gju=\x0e\t\n\nqfeof`w#wkfwl#`lnsofwfaf`bnf#nlqfqbgjlb`wjufqfif`wfg#aztjwklvw#bmzkjp#ebwkfq/tkj`k#`lvog`lsz#le#wkfwl#jmgj`bwfb#slojwj`bob``lvmwp#le`lmpwjwvwfptlqhfg#tjwkfq?,b=?,oj=le#kjp#ojefb``lnsbmjfg`ojfmwTjgwksqfufmw#wkfOfdjpobwjufgjeefqfmwozwldfwkfq#jmkbp#pfufqboelq#bmlwkfqwf{w#le#wkfelvmgfg#wkff#tjwk#wkf#jp#vpfg#elq`kbmdfg#wkfvpvbooz#wkfsob`f#tkfqftkfqfbp#wkf=#?b#kqfe>!!=?b#kqfe>!wkfnpfoufp/bowklvdk#kfwkbw#`bm#afwqbgjwjlmboqlof#le#wkfbp#b#qfpvowqfnluf@kjoggfpjdmfg#aztfpw#le#wkfPlnf#sflsofsqlgv`wjlm/pjgf#le#wkfmftpofwwfqpvpfg#az#wkfgltm#wl#wkfb``fswfg#azojuf#jm#wkfbwwfnswp#wllvwpjgf#wkfeqfrvfm`jfpKltfufq/#jmsqldqbnnfqpbw#ofbpw#jmbssql{jnbwfbowklvdk#jwtbp#sbqw#lebmg#ubqjlvpDlufqmlq#lewkf#bqwj`ofwvqmfg#jmwl=?b#kqfe>!,wkf#f`lmlnzjp#wkf#nlpwnlpw#tjgfoztlvog#obwfqbmg#sfqkbspqjpf#wl#wkfl``vqp#tkfmvmgfq#tkj`k`lmgjwjlmp-wkf#tfpwfqmwkflqz#wkbwjp#sqlgv`fgwkf#`jwz#lejm#tkj`k#kfpffm#jm#wkfwkf#`fmwqboavjogjmd#lenbmz#le#kjpbqfb#le#wkfjp#wkf#lmoznlpw#le#wkfnbmz#le#wkfwkf#TfpwfqmWkfqf#jp#mlf{wfmgfg#wlPwbwjpwj`bo`lopsbm>1#\x7fpklqw#pwlqzslppjaof#wlwlsloldj`bo`qjwj`bo#leqfslqwfg#wlb#@kqjpwjbmgf`jpjlm#wljp#frvbo#wlsqlaofnp#leWkjp#`bm#afnfq`kbmgjpfelq#nlpw#leml#fujgfm`ffgjwjlmp#lefofnfmwp#jm%rvlw8-#Wkf`ln,jnbdfp,tkj`k#nbhfpwkf#sql`fppqfnbjmp#wkfojwfqbwvqf/jp#b#nfnafqwkf#slsvobqwkf#bm`jfmwsqlaofnp#jmwjnf#le#wkfgfefbwfg#azalgz#le#wkfb#eft#zfbqpnv`k#le#wkfwkf#tlqh#le@bojelqmjb/pfqufg#bp#bdlufqmnfmw-`lm`fswp#lenlufnfmw#jm\n\n?gju#jg>!jw!#ubovf>!obmdvbdf#lebp#wkfz#bqfsqlgv`fg#jmjp#wkbw#wkff{sobjm#wkfgju=?,gju=\tKltfufq#wkfofbg#wl#wkf\n?b#kqfe>!,tbp#dqbmwfgsflsof#kbuf`lmwjmvbooztbp#pffm#bpbmg#qfobwfgwkf#qlof#lesqlslpfg#azle#wkf#afpwfb`k#lwkfq-@lmpwbmwjmfsflsof#eqlngjbof`wp#lewl#qfujpjlmtbp#qfmbnfgb#plvq`f#lewkf#jmjwjboobvm`kfg#jmsqlujgf#wkfwl#wkf#tfpwtkfqf#wkfqfbmg#pjnjobqafwtffm#wtljp#bopl#wkfFmdojpk#bmg`lmgjwjlmp/wkbw#jw#tbpfmwjwofg#wlwkfnpfoufp-rvbmwjwz#leqbmpsbqfm`zwkf#pbnf#bpwl#iljm#wkf`lvmwqz#bmgwkjp#jp#wkfWkjp#ofg#wlb#pwbwfnfmw`lmwqbpw#wlobpwJmgf{Lewkqlvdk#kjpjp#gfpjdmfgwkf#wfqn#jpjp#sqlujgfgsqlwf`w#wkfmd?,b=?,oj=Wkf#`vqqfmwwkf#pjwf#lepvapwbmwjbof{sfqjfm`f/jm#wkf#Tfpwwkfz#pklvogpolufm(ajmb`lnfmwbqjlpvmjufqpjgbg`lmgj`jlmfpb`wjujgbgfpf{sfqjfm`jbwf`mlold/Absqlgv``j/_msvmwvb`j/_mbsoj`b`j/_m`lmwqbpf/]b`bwfdlq/Abpqfdjpwqbqpfsqlefpjlmbowqbwbnjfmwlqfd/Apwqbwfpf`qfwbq/Absqjm`jsbofpsqlwf``j/_mjnslqwbmwfpjnslqwbm`jbslpjajojgbgjmwfqfpbmwf`qf`jnjfmwlmf`fpjgbgfppvp`qjajqpfbpl`jb`j/_mgjpslmjaofpfubovb`j/_mfpwvgjbmwfpqfpslmpbaofqfplov`j/_mdvbgbobibqbqfdjpwqbglplslqwvmjgbg`lnfq`jbofpelwldqbe/Abbvwlqjgbgfpjmdfmjfq/Abwfofujpj/_m`lnsfwfm`jblsfqb`jlmfpfpwbaof`jglpjnsofnfmwfb`wvbonfmwfmbufdb`j/_m`lmelqnjgbgojmf.kfjdkw9elmw.ebnjoz9!#9#!kwws9,,bssoj`bwjlmpojmh!#kqfe>!psf`jej`booz,,?"X@GBWBX\tLqdbmjybwjlmgjpwqjavwjlm3s{8#kfjdkw9qfobwjlmpkjsgfuj`f.tjgwk?gju#`obpp>!?obafo#elq>!qfdjpwqbwjlm?,mlp`qjsw=\t,jmgf{-kwno!tjmglt-lsfm+#"jnslqwbmw8bssoj`bwjlm,jmgfsfmgfm`f,,ttt-dlldoflqdbmjybwjlmbvwl`lnsofwfqfrvjqfnfmwp`lmpfqubwjuf?elqn#mbnf>!jmwfoof`wvbonbqdjm.ofew92;wk#`fmwvqzbm#jnslqwbmwjmpwjwvwjlmpbaaqfujbwjlm?jnd#`obpp>!lqdbmjpbwjlm`jujojybwjlm2:wk#`fmwvqzbq`kjwf`wvqfjm`lqslqbwfg13wk#`fmwvqz.`lmwbjmfq!=nlpw#mlwbaoz,=?,b=?,gju=mlwjej`bwjlm$vmgfejmfg$*Evqwkfqnlqf/afojfuf#wkbwjmmfqKWNO#>#sqjlq#wl#wkfgqbnbwj`boozqfefqqjmd#wlmfdlwjbwjlmpkfbgrvbqwfqpPlvwk#Beqj`bvmpv``fppevoSfmmpzoubmjbBp#b#qfpvow/?kwno#obmd>!%ow8,pvs%dw8gfbojmd#tjwkskjobgfoskjbkjpwlqj`booz*8?,p`qjsw=\tsbggjmd.wls9f{sfqjnfmwbodfwBwwqjavwfjmpwqv`wjlmpwf`kmloldjfpsbqw#le#wkf#>evm`wjlm+*xpvap`qjswjlmo-gwg!=\x0e\t?kwdfldqbskj`bo@lmpwjwvwjlm$/#evm`wjlm+pvsslqwfg#azbdqj`vowvqbo`lmpwqv`wjlmsvaoj`bwjlmpelmw.pjyf9#2b#ubqjfwz#le?gju#pwzof>!Fm`z`olsfgjbjeqbnf#pq`>!gfnlmpwqbwfgb``lnsojpkfgvmjufqpjwjfpGfnldqbskj`p*8?,p`qjsw=?gfgj`bwfg#wlhmltofgdf#lepbwjpeb`wjlmsbqwj`vobqoz?,gju=?,gju=Fmdojpk#+VP*bssfmg@kjog+wqbmpnjppjlmp-#Kltfufq/#jmwfoojdfm`f!#wbajmgf{>!eolbw9qjdkw8@lnnlmtfbowkqbmdjmd#eqlnjm#tkj`k#wkfbw#ofbpw#lmfqfsqlgv`wjlmfm`z`olsfgjb8elmw.pjyf92ivqjpgj`wjlmbw#wkbw#wjnf!=?b#`obpp>!Jm#bggjwjlm/gfp`qjswjlm(`lmufqpbwjlm`lmwb`w#tjwkjp#dfmfqboozq!#`lmwfmw>!qfsqfpfmwjmd%ow8nbwk%dw8sqfpfmwbwjlml``bpjlmbooz?jnd#tjgwk>!mbujdbwjlm!=`lnsfmpbwjlm`kbnsjlmpkjsnfgjb>!boo!#ujlobwjlm#leqfefqfm`f#wlqfwvqm#wqvf8Pwqj`w,,FM!#wqbmpb`wjlmpjmwfqufmwjlmufqjej`bwjlmJmelqnbwjlm#gjeej`vowjfp@kbnsjlmpkjs`bsbajojwjfp?"Xfmgje^..=~\t?,p`qjsw=\t@kqjpwjbmjwzelq#f{bnsof/Sqlefppjlmboqfpwqj`wjlmppvddfpw#wkbwtbp#qfofbpfg+pv`k#bp#wkfqfnluf@obpp+vmfnsolznfmwwkf#Bnfqj`bmpwqv`wvqf#le,jmgf{-kwno#svaojpkfg#jmpsbm#`obpp>!!=?b#kqfe>!,jmwqlgv`wjlmafolmdjmd#wl`objnfg#wkbw`lmpfrvfm`fp?nfwb#mbnf>!Dvjgf#wl#wkflufqtkfonjmdbdbjmpw#wkf#`lm`fmwqbwfg/\t-mlmwlv`k#lapfqubwjlmp?,b=\t?,gju=\te#+gl`vnfmw-alqgfq9#2s{#xelmw.pjyf92wqfbwnfmw#le3!#kfjdkw>!2nlgjej`bwjlmJmgfsfmgfm`fgjujgfg#jmwldqfbwfq#wkbmb`kjfufnfmwpfpwbaojpkjmdIbubP`qjsw!#mfufqwkfofpppjdmjej`bm`fAqlbg`bpwjmd=%maps8?,wg=`lmwbjmfq!=\tpv`k#bp#wkf#jmeovfm`f#leb#sbqwj`vobqpq`>$kwws9,,mbujdbwjlm!#kboe#le#wkf#pvapwbmwjbo#%maps8?,gju=bgubmwbdf#legjp`lufqz#leevmgbnfmwbo#nfwqlslojwbmwkf#lsslpjwf!#{no9obmd>!gfojafqbwfozbojdm>`fmwfqfulovwjlm#lesqfpfqubwjlmjnsqlufnfmwpafdjmmjmd#jmIfpvp#@kqjpwSvaoj`bwjlmpgjpbdqffnfmwwf{w.bojdm9q/#evm`wjlm+*pjnjobqjwjfpalgz=?,kwno=jp#`vqqfmwozboskbafwj`bojp#plnfwjnfpwzsf>!jnbdf,nbmz#le#wkf#eolt9kjggfm8bubjobaof#jmgfp`qjaf#wkff{jpwfm`f#leboo#lufq#wkfwkf#Jmwfqmfw\n?vo#`obpp>!jmpwboobwjlmmfjdkalqkllgbqnfg#elq`fpqfgv`jmd#wkf`lmwjmvfp#wlMlmfwkfofpp/wfnsfqbwvqfp\t\n\n?b#kqfe>!`olpf#wl#wkff{bnsofp#le#jp#balvw#wkf+pff#afolt*-!#jg>!pfbq`ksqlefppjlmbojp#bubjobaofwkf#leej`jbo\n\n?,p`qjsw=\t\t\n\n?gju#jg>!b``fofqbwjlmwkqlvdk#wkf#Kboo#le#Ebnfgfp`qjswjlmpwqbmpobwjlmpjmwfqefqfm`f#wzsf>$wf{w,qf`fmw#zfbqpjm#wkf#tlqogufqz#slsvobqxab`hdqlvmg9wqbgjwjlmbo#plnf#le#wkf#`lmmf`wfg#wlf{soljwbwjlmfnfqdfm`f#le`lmpwjwvwjlmB#Kjpwlqz#lepjdmjej`bmw#nbmveb`wvqfgf{sf`wbwjlmp=?mlp`qjsw=?`bm#af#elvmgaf`bvpf#wkf#kbp#mlw#affmmfjdkalvqjmdtjwklvw#wkf#bggfg#wl#wkf\n?oj#`obpp>!jmpwqvnfmwboPlujfw#Vmjlmb`hmltofgdfgtkj`k#`bm#afmbnf#elq#wkfbwwfmwjlm#wlbwwfnswp#wl#gfufolsnfmwpJm#eb`w/#wkf?oj#`obpp>!bjnsoj`bwjlmppvjwbaof#elqnv`k#le#wkf#`lolmjybwjlmsqfpjgfmwjbo`bm`foAvaaof#Jmelqnbwjlmnlpw#le#wkf#jp#gfp`qjafgqfpw#le#wkf#nlqf#lq#ofppjm#PfswfnafqJmwfoojdfm`fpq`>!kwws9,,s{8#kfjdkw9#bubjobaof#wlnbmveb`wvqfqkvnbm#qjdkwpojmh#kqfe>!,bubjobajojwzsqlslqwjlmbolvwpjgf#wkf#bpwqlmlnj`bokvnbm#afjmdpmbnf#le#wkf#bqf#elvmg#jmbqf#abpfg#lmpnboofq#wkbmb#sfqplm#tklf{sbmpjlm#lebqdvjmd#wkbwmlt#hmltm#bpJm#wkf#fbqozjmwfqnfgjbwfgfqjufg#eqlnP`bmgjmbujbm?,b=?,gju=\x0e\t`lmpjgfq#wkfbm#fpwjnbwfgwkf#Mbwjlmbo?gju#jg>!sbdqfpvowjmd#jm`lnnjppjlmfgbmboldlvp#wlbqf#qfrvjqfg,vo=\t?,gju=\ttbp#abpfg#lmbmg#af`bnf#b%maps8%maps8w!#ubovf>!!#tbp#`bswvqfgml#nlqf#wkbmqfpsf`wjufoz`lmwjmvf#wl#=\x0e\t?kfbg=\x0e\t?tfqf#`qfbwfgnlqf#dfmfqbojmelqnbwjlm#vpfg#elq#wkfjmgfsfmgfmw#wkf#Jnsfqjbo`lnslmfmw#lewl#wkf#mlqwkjm`ovgf#wkf#@lmpwqv`wjlmpjgf#le#wkf#tlvog#mlw#afelq#jmpwbm`fjmufmwjlm#lenlqf#`lnsof{`loof`wjufozab`hdqlvmg9#wf{w.bojdm9#jwp#lqjdjmbojmwl#b``lvmwwkjp#sql`fppbm#f{wfmpjufkltfufq/#wkfwkfz#bqf#mlwqfif`wfg#wkf`qjwj`jpn#legvqjmd#tkj`ksqlabaoz#wkfwkjp#bqwj`of+evm`wjlm+*xJw#pklvog#afbm#bdqffnfmwb``jgfmwboozgjeefqp#eqlnBq`kjwf`wvqfafwwfq#hmltmbqqbmdfnfmwpjmeovfm`f#lmbwwfmgfg#wkfjgfmwj`bo#wlplvwk#le#wkfsbpp#wkqlvdk{no!#wjwof>!tfjdkw9alog8`qfbwjmd#wkfgjpsobz9mlmfqfsob`fg#wkf?jnd#pq`>!,jkwwsp9,,ttt-Tlqog#Tbq#JJwfpwjnlmjbopelvmg#jm#wkfqfrvjqfg#wl#bmg#wkbw#wkfafwtffm#wkf#tbp#gfpjdmfg`lmpjpwp#le#`lmpjgfqbaozsvaojpkfg#azwkf#obmdvbdf@lmpfqubwjlm`lmpjpwfg#leqfefq#wl#wkfab`h#wl#wkf#`pp!#nfgjb>!Sflsof#eqln#bubjobaof#lmsqlufg#wl#afpvddfpwjlmp!tbp#hmltm#bpubqjfwjfp#leojhfoz#wl#af`lnsqjpfg#lepvsslqw#wkf#kbmgp#le#wkf`lvsofg#tjwk`lmmf`w#bmg#alqgfq9mlmf8sfqelqnbm`fpafelqf#afjmdobwfq#af`bnf`bo`vobwjlmplewfm#`boofgqfpjgfmwp#lenfbmjmd#wkbw=?oj#`obpp>!fujgfm`f#elqf{sobmbwjlmpfmujqlmnfmwp!=?,b=?,gju=tkj`k#booltpJmwqlgv`wjlmgfufolsfg#azb#tjgf#qbmdflm#afkboe#leubojdm>!wls!sqjm`jsof#lebw#wkf#wjnf/?,mlp`qjsw=\x0epbjg#wl#kbufjm#wkf#ejqpwtkjof#lwkfqpkzslwkfwj`boskjolplskfqpsltfq#le#wkf`lmwbjmfg#jmsfqelqnfg#azjmbajojwz#wltfqf#tqjwwfmpsbm#pwzof>!jmsvw#mbnf>!wkf#rvfpwjlmjmwfmgfg#elqqfif`wjlm#lejnsojfp#wkbwjmufmwfg#wkfwkf#pwbmgbqgtbp#sqlabaozojmh#afwtffmsqlefpplq#lejmwfqb`wjlmp`kbmdjmd#wkfJmgjbm#L`fbm#`obpp>!obpwtlqhjmd#tjwk$kwws9,,ttt-zfbqp#afelqfWkjp#tbp#wkfqf`qfbwjlmbofmwfqjmd#wkfnfbpvqfnfmwpbm#f{wqfnfozubovf#le#wkfpwbqw#le#wkf\t?,p`qjsw=\t\tbm#feelqw#wljm`qfbpf#wkfwl#wkf#plvwkpsb`jmd>!3!=pveej`jfmwozwkf#Fvqlsfbm`lmufqwfg#wl`ofbqWjnflvwgjg#mlw#kbuf`lmpfrvfmwozelq#wkf#mf{wf{wfmpjlm#lef`lmlnj`#bmgbowklvdk#wkfbqf#sqlgv`fgbmg#tjwk#wkfjmpveej`jfmwdjufm#az#wkfpwbwjmd#wkbwf{sfmgjwvqfp?,psbm=?,b=\twklvdkw#wkbwlm#wkf#abpjp`foosbggjmd>jnbdf#le#wkfqfwvqmjmd#wljmelqnbwjlm/pfsbqbwfg#azbppbppjmbwfgp!#`lmwfmw>!bvwklqjwz#lemlqwktfpwfqm?,gju=\t?gju#!=?,gju=\x0e\t##`lmpvowbwjlm`lnnvmjwz#lewkf#mbwjlmbojw#pklvog#afsbqwj`jsbmwp#bojdm>!ofewwkf#dqfbwfpwpfof`wjlm#lepvsfqmbwvqbogfsfmgfmw#lmjp#nfmwjlmfgbooltjmd#wkftbp#jmufmwfgb``lnsbmzjmdkjp#sfqplmbobubjobaof#bwpwvgz#le#wkflm#wkf#lwkfqf{f`vwjlm#leKvnbm#Qjdkwpwfqnp#le#wkfbppl`jbwjlmpqfpfbq`k#bmgpv``ffgfg#azgfefbwfg#wkfbmg#eqln#wkfavw#wkfz#bqf`lnnbmgfq#lepwbwf#le#wkfzfbqp#le#bdfwkf#pwvgz#le?vo#`obpp>!psob`f#jm#wkftkfqf#kf#tbp?oj#`obpp>!ewkfqf#bqf#mltkj`k#af`bnfkf#svaojpkfgf{sqfppfg#jmwl#tkj`k#wkf`lnnjppjlmfqelmw.tfjdkw9wfqqjwlqz#lef{wfmpjlmp!=Qlnbm#Fnsjqffrvbo#wl#wkfJm#`lmwqbpw/kltfufq/#bmgjp#wzsj`boozbmg#kjp#tjef+bopl#`boofg=?vo#`obpp>!feef`wjufoz#fuloufg#jmwlpffn#wl#kbuftkj`k#jp#wkfwkfqf#tbp#mlbm#f{`foofmwboo#le#wkfpfgfp`qjafg#azJm#sqb`wj`f/aqlbg`bpwjmd`kbqdfg#tjwkqfeof`wfg#jmpvaif`wfg#wlnjojwbqz#bmgwl#wkf#sljmwf`lmlnj`boozpfwWbqdfwjmdbqf#b`wvboozuj`wlqz#lufq+*8?,p`qjsw=`lmwjmvlvpozqfrvjqfg#elqfulovwjlmbqzbm#feef`wjufmlqwk#le#wkf/#tkj`k#tbp#eqlmw#le#wkflq#lwkfqtjpfplnf#elqn#lekbg#mlw#affmdfmfqbwfg#azjmelqnbwjlm-sfqnjwwfg#wljm`ovgfp#wkfgfufolsnfmw/fmwfqfg#jmwlwkf#sqfujlvp`lmpjpwfmwozbqf#hmltm#bpwkf#ejfog#lewkjp#wzsf#ledjufm#wl#wkfwkf#wjwof#le`lmwbjmp#wkfjmpwbm`fp#lejm#wkf#mlqwkgvf#wl#wkfjqbqf#gfpjdmfg`lqslqbwjlmptbp#wkbw#wkflmf#le#wkfpfnlqf#slsvobqpv``ffgfg#jmpvsslqw#eqlnjm#gjeefqfmwglnjmbwfg#azgfpjdmfg#elqltmfqpkjs#lebmg#slppjaozpwbmgbqgjyfgqfpslmpfWf{wtbp#jmwfmgfgqf`fjufg#wkfbppvnfg#wkbwbqfbp#le#wkfsqjnbqjoz#jmwkf#abpjp#lejm#wkf#pfmpfb``lvmwp#elqgfpwqlzfg#azbw#ofbpw#wtltbp#gf`obqfg`lvog#mlw#afPf`qfwbqz#lebssfbq#wl#afnbqdjm.wls92,]_p(\x7f_p(\',df*xwkqlt#f~8wkf#pwbqw#lewtl#pfsbqbwfobmdvbdf#bmgtkl#kbg#affmlsfqbwjlm#legfbwk#le#wkfqfbo#mvnafqp\n?ojmh#qfo>!sqlujgfg#wkfwkf#pwlqz#le`lnsfwjwjlmpfmdojpk#+VH*fmdojpk#+VP*<p<R<Q<_<R<W<M=l<S=m<V<T=m=l<S=m<V<T=m=l<S=m<V<R5h4U4]4D5f4E\nAO\x05Gx\bTA\nzk\vBl\bQ\x7f\bTA\nzk\vUm\bQ\x7f\bTA\nzk\npe\x05u|\ti@\tcT\bVV\n\\}\nxS\tVp\x05tS\x05k`\t[X\t[X\vHR\bPv\bTW\bUe\n\x7fa\bQp\v_W\vWs\nxS\vAz\n_y\x04Khjmelqnb`j/_mkfqqbnjfmwbpfof`wq/_mj`lgfp`qjs`j/_m`obpjej`bglp`lml`jnjfmwlsvaoj`b`j/_mqfob`jlmbgbpjmelqn/Mwj`bqfob`jlmbglpgfsbqwbnfmwlwqbabibglqfpgjqf`wbnfmwfbzvmwbnjfmwlnfq`bglOjaqf`lmw/M`wfmlpkbajwb`jlmfp`vnsojnjfmwlqfpwbvqbmwfpgjpslpj`j/_m`lmpf`vfm`jbfof`wq/_mj`bbsoj`b`jlmfpgfp`lmf`wbgljmpwbob`j/_mqfbojyb`j/_mvwjojyb`j/_mfm`j`olsfgjbfmefqnfgbgfpjmpwqvnfmwlpf{sfqjfm`jbpjmpwjwv`j/_msbqwj`vobqfppva`bwfdlqjb=n<R<W=`<V<R<L<R=m=m<T<T=l<\\<]<R=n=g<]<R<W=`=d<Y<S=l<R=m=n<R<P<R<Z<Y=n<Y<X=l=o<_<T=i=m<W=o=k<\\<Y=m<Y<U=k<\\=m<^=m<Y<_<X<\\<L<R=m=m<T=c<p<R=m<V<^<Y<X=l=o<_<T<Y<_<R=l<R<X<\\<^<R<S=l<R=m<X<\\<Q<Q=g=i<X<R<W<Z<Q=g<T<P<Y<Q<Q<R<p<R=m<V<^=g=l=o<]<W<Y<U<p<R=m<V<^<\\=m=n=l<\\<Q=g<Q<T=k<Y<_<R=l<\\<]<R=n<Y<X<R<W<Z<Y<Q=o=m<W=o<_<T=n<Y<S<Y=l=`<r<X<Q<\\<V<R<S<R=n<R<P=o=l<\\<]<R=n=o<\\<S=l<Y<W=c<^<R<R<]=e<Y<R<X<Q<R<_<R=m<^<R<Y<_<R=m=n<\\=n=`<T<X=l=o<_<R<U=h<R=l=o<P<Y=i<R=l<R=d<R<S=l<R=n<T<^=m=m=g<W<V<\\<V<\\<Z<X=g<U<^<W<\\=m=n<T<_=l=o<S<S=g<^<P<Y=m=n<Y=l<\\<]<R=n<\\=m<V<\\<[<\\<W<S<Y=l<^=g<U<X<Y<W<\\=n=`<X<Y<Q=`<_<T<S<Y=l<T<R<X<]<T<[<Q<Y=m<R=m<Q<R<^<Y<P<R<P<Y<Q=n<V=o<S<T=n=`<X<R<W<Z<Q<\\=l<\\<P<V<\\=i<Q<\\=k<\\<W<R<L<\\<]<R=n<\\<N<R<W=`<V<R=m<R<^=m<Y<P<^=n<R=l<R<U<Q<\\=k<\\<W<\\=m<S<T=m<R<V=m<W=o<Z<]=g=m<T=m=n<Y<P<S<Y=k<\\=n<T<Q<R<^<R<_<R<S<R<P<R=e<T=m<\\<U=n<R<^<S<R=k<Y<P=o<S<R<P<R=e=`<X<R<W<Z<Q<R=m=m=g<W<V<T<]=g=m=n=l<R<X<\\<Q<Q=g<Y<P<Q<R<_<T<Y<S=l<R<Y<V=n<M<Y<U=k<\\=m<P<R<X<Y<W<T=n<\\<V<R<_<R<R<Q<W<\\<U<Q<_<R=l<R<X<Y<^<Y=l=m<T=c=m=n=l<\\<Q<Y=h<T<W=`<P=g=o=l<R<^<Q=c=l<\\<[<Q=g=i<T=m<V<\\=n=`<Q<Y<X<Y<W=b=c<Q<^<\\=l=c<P<Y<Q=`=d<Y<P<Q<R<_<T=i<X<\\<Q<Q<R<U<[<Q<\\=k<T=n<Q<Y<W=`<[=c=h<R=l=o<P<\\<N<Y<S<Y=l=`<P<Y=m=c=j<\\<[<\\=e<T=n=g<w=o=k=d<T<Y\fHD\fHU\fIl\fHn\fHy\fH\\\fHD\fIk\fHi\fHF\fHD\fIk\fHy\fHS\fHC\fHR\fHy\fH\\\fIk\fHn\fHi\fHD\fIa\fHC\fHy\fIa\fHC\fHR\fH{\fHR\fHk\fHM\fH@\fHR\fH\\\fIk\fHy\fHS\fHT\fIl\fHJ\fHS\fHC\fHR\fHF\fHU\fH^\fIk\fHT\fHS\fHn\fHU\fHA\fHR\fH\\\fHH\fHi\fHF\fHD\fIl\fHY\fHR\fH^\fIk\fHT\fIk\fHY\fHR\fHy\fH\\\fHH\fIk\fHB\fIk\fH\\\fIk\fHU\fIg\fHD\fIk\fHT\fHy\fHH\fIk\fH@\fHU\fIm\fHH\fHT\fHR\fHk\fHs\fHU\fIg\fH{\fHR\fHp\fHR\fHD\fIk\fHB\fHS\fHD\fHs\fHy\fH\\\fHH\fHR\fHy\fH\\\fHD\fHR\fHe\fHD\fHy\fIk\fHC\fHU\fHR\fHm\fHT\fH@\fHT\fIk\fHA\fHR\fH[\fHR\fHj\fHF\fHy\fIk\fH^\fHS\fHC\fIk\fHZ\fIm\fH\\\fIn\fHk\fHT\fHy\fIk\fHt\fHn\fHs\fIk\fHB\fIk\fH\\\fIl\fHT\fHy\fHH\fHR\fHB\fIk\fH\\\fHR\fH^\fIk\fHy\fH\\\fHi\fHK\fHS\fHy\fHi\fHF\fHD\fHR\fHT\fHB\fHR\fHp\fHB\fIm\fHq\fIk\fHy\fHR\fH\\\fHO\fHU\fIg\fHH\fHR\fHy\fHM\fHP\fIl\fHC\fHU\fHR\fHn\fHU\fIg\fHs\fH^\fHZ\fH@\fIa\fHJ\fH^\fHS\fHC\fHR\fHp\fIl\fHY\fHD\fHp\fHR\fHH\fHR\fHy\fId\fHT\fIk\fHj\fHF\fHy\fHR\fHY\fHR\fH^\fIl\fHJ\fIk\fHD\fIk\fHF\fIn\fH\\\fIl\fHF\fHR\fHD\fIl\fHe\fHT\fHy\fIk\fHU\fIg\fH{\fIl\fH@\fId\fHL\fHy\fHj\fHF\fHy\fIl\fHY\fH\\\fIa\fH[\fH{\fHR\fHn\fHY\fHj\fHF\fHy\fIg\fHp\fHS\fH^\fHR\fHp\fHR\fHD\fHR\fHT\fHU\fHB\fHH\fHU\fHB\fIk\fHn\fHe\fHD\fHy\fIl\fHC\fHR\fHU\fIn\fHJ\fH\\\fIa\fHp\fHT\fIn\fHv\fIl\fHF\fHT\fHn\fHJ\fHT\fHY\fHR\fH^\fHU\fIg\fHD\fHR\fHU\fIg\fHH\fIl\fHp\fId\fHT\fIk\fHY\fHR\fHF\fHT\fHp\fHD\fHH\fHR\fHD\fIk\fHH\fHR\fHp\fHR\fH\\\fIl\fHt\fHR\fHC\fH^\fHp\fHS\fH^\fIk\fHD\fIl\fHv\fIk\fHp\fHR\fHn\fHv\fHF\fHH\fIa\fH\\\fH{\fIn\fH{\fH^\fHp\fHR\fHH\fIk\fH@\fHR\fHU\fH\\\fHj\fHF\fHD\fIk\fHY\fHR\fHU\fHD\fHk\fHT\fHy\fHR\fHT\fIm\fH@\fHU\fH\\\fHU\fHD\fIk\fHk\fHT\fHT\fIk\fHT\fHU\fHS\fHH\fH@\fHM\fHP\fIk\fHt\fHs\fHD\fHR\fHH\fH^\fHR\fHZ\fHF\fHR\fHn\fHv\fHZ\fIa\fH\\\fIl\fH@\fHM\fHP\fIl\fHU\fIg\fHH\fIk\fHT\fHR\fHd\fHs\fHZ\fHR\fHC\fHJ\fHT\fHy\fHH\fIl\fHp\fHR\fHH\fIl\fHY\fHR\fH^\fHR\fHU\fHp\fHR\fH\\\fHF\fHs\fHD\fHR\fH\\\fHz\fHD\fIk\fHT\fHM\fHP\fHy\fHB\fHS\fH^\fHR\fHe\fHT\fHy\fIl\fHy\fIk\fHY\fH^\fH^\fH{\fHH\fHR\fHz\fHR\fHD\fHR\fHi\fH\\\fIa\fHI\fHp\fHU\fHR\fHn\fHJ\fIk\fHz\fHR\fHF\fHU\fH^\fIl\fHD\fHS\fHC\fHB\fH@\fHS\fHD\fHR\fH@\fId\fHn\fHy\fHy\fHU\fIl\fHn\fHy\fHU\fHD\fHR\fHJ\fIk\fHH\fHR\fHU\fHB\fH^\fIk\fHy\fHR\fHG\fIl\fHp\fH@\fHy\fHS\fHH\fIm\fH\\\fHH\fHB\fHR\fHn\fH{\fHY\fHU\fIl\fHn\fH\\\fIg\fHp\fHP\fHB\fHS\fH^\fIl\fHj\fH\\\fIg\fHF\fHT\fIk\fHD\fHR\fHC\fHR\fHJ\fHY\fH^\fIk\fHD\fIk\fHz\fHR\fHH\fHR\fHy\fH\\\fIl\fH@\fHe\fHD\fHy\fHR\fHp\fHY\fHR\fH@\fHF\fIn\fH\\\fHR\fH@\fHM\fHP\fHR\fHT\fI`\fHJ\fHR\fHZ\fIk\fHC\fH\\\fHy\fHS\fHC\fIk\fHy\fHU\fHR\fHn\fHi\fHy\fHT\fH\\\fH@\fHD\fHR\fHc\fHY\fHU\fHR\fHn\fHT\fIa\fHI\fH^\fHB\fHS\fH^\fIk\fH^\fIk\fHz\fHy\fHY\fHS\fH[\fHC\fHy\fIa\fH\\\fHn\fHT\fHB\fIn\fHU\fHI\fHR\fHD\fHR4F4_4F4[5f4U5i4X4K4]5o4E4D5d4K4_4[4E4K5h4Y5m4A4E5i5d4K4Z5f4U4K5h4B4K4Y4E4K5h5i4^5f4C4K5h4U4K5i4E4K5h5o4K4F4D4K5h4]4C5d4C4D4]5j4K5i4@4K5h4C5d5h4E4K5h4U4K5h5i4K5h5i5d5n4U4K5h4U4]4D5f4K5h4_4]5f4U4K5h4@5d4K5h4K5h4\\5k4K4D4K5h4A5f4K4E4K5h4A5n5d5n4K5h5o4]5f5i4K5h4U4]4K5n5i4A5m5d4T4E4K5h4G4K5j5f5i4X4K5k4C4E4K5h5i4]4O4E4K5h5n4]4N5j4K5h4X4D4K4D4K5h4A5d4K4]4K5h4@4C5f4C4K5h4O4_4]4E4K5h4U5h5d5i5i4@5i5d4U4E4K5h4]4A5i5j4K5h5j5n4K4[5m5h4_4[5f5j4K5h5o5d5f4F4K5h4C5j5f4K4D4]5o4K4F5k4K5h4]5f4K4Z4F4A5f4K4F5f4D4F5d5n5f4F4K5h4O5d5h5e4K5h4D4]5f4C4K5h5o5h4K5i4K5h4]4K4D4[4K5h4X4B4Y5f4_5f4K4]4K4F4K5h4G4K5h4G4K5h4Y5h4K4E4K5h4A4C5f4G4K5h4^5d4K4]4K5h4B5h5f4@4K5h4@5i5f4U4K5h4U4K5i5k4K5h4@5i4K5h4K5h4_4K4U4E5i4X4K5k4C5k4K5h4]4J5f4_4K5h4C4B5d5h4K5h5m5j5f4E4K5h5o4F4K4D4K5h4C5d4]5f4K5h4C4]5d4_4K4_4F4V4]5n4F4Y4K5i5f5i4K5h4D5j4K4F4K5h4U4T5f5ifmwfqwbjmnfmwvmgfqpwbmgjmd#>#evm`wjlm+*-isd!#tjgwk>!`lmejdvqbwjlm-smd!#tjgwk>!?algz#`obpp>!Nbwk-qbmgln+*`lmwfnslqbqz#Vmjwfg#Pwbwfp`jq`vnpwbm`fp-bssfmg@kjog+lqdbmjybwjlmp?psbm#`obpp>!!=?jnd#pq`>!,gjpwjmdvjpkfgwklvpbmgp#le#`lnnvmj`bwjlm`ofbq!=?,gju=jmufpwjdbwjlmebuj`lm-j`l!#nbqdjm.qjdkw9abpfg#lm#wkf#Nbppb`kvpfwwpwbaof#alqgfq>jmwfqmbwjlmbobopl#hmltm#bpsqlmvm`jbwjlmab`hdqlvmg9 esbggjmd.ofew9Elq#f{bnsof/#njp`foobmflvp%ow8,nbwk%dw8spz`kloldj`bojm#sbqwj`vobqfbq`k!#wzsf>!elqn#nfwklg>!bp#lsslpfg#wlPvsqfnf#@lvqwl``bpjlmbooz#Bggjwjlmbooz/Mlqwk#Bnfqj`bs{8ab`hdqlvmglsslqwvmjwjfpFmwfqwbjmnfmw-wlOltfq@bpf+nbmveb`wvqjmdsqlefppjlmbo#`lnajmfg#tjwkElq#jmpwbm`f/`lmpjpwjmd#le!#nb{ofmdwk>!qfwvqm#ebopf8`lmp`jlvpmfppNfgjwfqqbmfbmf{wqblqgjmbqzbppbppjmbwjlmpvapfrvfmwoz#avwwlm#wzsf>!wkf#mvnafq#lewkf#lqjdjmbo#`lnsqfkfmpjufqfefqp#wl#wkf?,vo=\t?,gju=\tskjolplskj`bool`bwjlm-kqfetbp#svaojpkfgPbm#Eqbm`jp`l+evm`wjlm+*x\t?gju#jg>!nbjmplskjpwj`bwfgnbwkfnbwj`bo#,kfbg=\x0e\t?algzpvddfpwp#wkbwgl`vnfmwbwjlm`lm`fmwqbwjlmqfobwjlmpkjspnbz#kbuf#affm+elq#f{bnsof/Wkjp#bqwj`of#jm#plnf#`bpfpsbqwp#le#wkf#gfejmjwjlm#leDqfbw#Aqjwbjm#`foosbggjmd>frvjubofmw#wlsob`fklogfq>!8#elmw.pjyf9#ivpwjej`bwjlmafojfufg#wkbwpveefqfg#eqlnbwwfnswfg#wl#ofbgfq#le#wkf`qjsw!#pq`>!,+evm`wjlm+*#xbqf#bubjobaof\t\n?ojmh#qfo>!#pq`>$kwws9,,jmwfqfpwfg#jm`lmufmwjlmbo#!#bow>!!#,=?,bqf#dfmfqboozkbp#bopl#affmnlpw#slsvobq#`lqqfpslmgjmd`qfgjwfg#tjwkwzof>!alqgfq9?,b=?,psbm=?,-dje!#tjgwk>!?jeqbnf#pq`>!wbaof#`obpp>!jmojmf.aol`h8b``lqgjmd#wl#wldfwkfq#tjwkbssql{jnbwfozsbqojbnfmwbqznlqf#bmg#nlqfgjpsobz9mlmf8wqbgjwjlmboozsqfglnjmbmwoz%maps8\x7f%maps8%maps8?,psbm=#`foopsb`jmd>?jmsvw#mbnf>!lq!#`lmwfmw>!`lmwqlufqpjbosqlsfqwz>!ld9,{.pkl`htbuf.gfnlmpwqbwjlmpvqqlvmgfg#azMfufqwkfofpp/tbp#wkf#ejqpw`lmpjgfqbaof#Bowklvdk#wkf#`loobalqbwjlmpklvog#mlw#afsqlslqwjlm#le?psbm#pwzof>!hmltm#bp#wkf#pklqwoz#bewfqelq#jmpwbm`f/gfp`qjafg#bp#,kfbg=\t?algz#pwbqwjmd#tjwkjm`qfbpjmdoz#wkf#eb`w#wkbwgjp`vppjlm#lenjggof#le#wkfbm#jmgjujgvbogjeej`vow#wl#sljmw#le#ujftklnlpf{vbojwzb``fswbm`f#le?,psbm=?,gju=nbmveb`wvqfqplqjdjm#le#wkf`lnnlmoz#vpfgjnslqwbm`f#legfmlnjmbwjlmpab`hdqlvmg9# ofmdwk#le#wkfgfwfqnjmbwjlmb#pjdmjej`bmw!#alqgfq>!3!=qfulovwjlmbqzsqjm`jsofp#lejp#`lmpjgfqfgtbp#gfufolsfgJmgl.Fvqlsfbmuvomfqbaof#wlsqlslmfmwp#lebqf#plnfwjnfp`olpfq#wl#wkfMft#Zlqh#@jwz#mbnf>!pfbq`kbwwqjavwfg#wl`lvqpf#le#wkfnbwkfnbwj`jbmaz#wkf#fmg#lebw#wkf#fmg#le!#alqgfq>!3!#wf`kmloldj`bo-qfnluf@obpp+aqbm`k#le#wkffujgfm`f#wkbw"Xfmgje^..=\x0e\tJmpwjwvwf#le#jmwl#b#pjmdofqfpsf`wjufoz-bmg#wkfqfelqfsqlsfqwjfp#lejp#ol`bwfg#jmplnf#le#tkj`kWkfqf#jp#bopl`lmwjmvfg#wl#bssfbqbm`f#le#%bns8mgbpk8#gfp`qjafp#wkf`lmpjgfqbwjlmbvwklq#le#wkfjmgfsfmgfmwozfrvjssfg#tjwkglfp#mlw#kbuf?,b=?b#kqfe>!`lmevpfg#tjwk?ojmh#kqfe>!,bw#wkf#bdf#lebssfbq#jm#wkfWkfpf#jm`ovgfqfdbqgofpp#le`lvog#af#vpfg#pwzof>%rvlw8pfufqbo#wjnfpqfsqfpfmw#wkfalgz=\t?,kwno=wklvdkw#wl#afslsvobwjlm#leslppjajojwjfpsfq`fmwbdf#leb``fpp#wl#wkfbm#bwwfnsw#wlsqlgv`wjlm#leirvfqz,irvfqzwtl#gjeefqfmwafolmd#wl#wkffpwbaojpknfmwqfsob`jmd#wkfgfp`qjswjlm!#gfwfqnjmf#wkfbubjobaof#elqB``lqgjmd#wl#tjgf#qbmdf#le\n?gju#`obpp>!nlqf#`lnnlmozlqdbmjpbwjlmpevm`wjlmbojwztbp#`lnsofwfg#%bns8ngbpk8#sbqwj`jsbwjlmwkf#`kbqb`wfqbm#bggjwjlmbobssfbqp#wl#afeb`w#wkbw#wkfbm#f{bnsof#lepjdmjej`bmwozlmnlvpflufq>!af`bvpf#wkfz#bpzm`#>#wqvf8sqlaofnp#tjwkpffnp#wl#kbufwkf#qfpvow#le#pq`>!kwws9,,ebnjojbq#tjwkslppfppjlm#leevm`wjlm#+*#xwllh#sob`f#jmbmg#plnfwjnfppvapwbmwjbooz?psbm=?,psbm=jp#lewfm#vpfgjm#bm#bwwfnswdqfbw#gfbo#leFmujqlmnfmwbopv``fppevooz#ujqwvbooz#boo13wk#`fmwvqz/sqlefppjlmbopmf`fppbqz#wl#gfwfqnjmfg#az`lnsbwjajojwzaf`bvpf#jw#jpGj`wjlmbqz#lenlgjej`bwjlmpWkf#elooltjmdnbz#qfefq#wl9@lmpfrvfmwoz/Jmwfqmbwjlmbobowklvdk#plnfwkbw#tlvog#aftlqog$p#ejqpw`obppjejfg#bpalwwln#le#wkf+sbqwj`vobqozbojdm>!ofew!#nlpw#`lnnlmozabpjp#elq#wkfelvmgbwjlm#le`lmwqjavwjlmpslsvobqjwz#le`fmwfq#le#wkfwl#qfgv`f#wkfivqjpgj`wjlmpbssql{jnbwjlm#lmnlvpflvw>!Mft#Wfpwbnfmw`loof`wjlm#le?,psbm=?,b=?,jm#wkf#Vmjwfgejon#gjqf`wlq.pwqj`w-gwg!=kbp#affm#vpfgqfwvqm#wl#wkfbowklvdk#wkjp`kbmdf#jm#wkfpfufqbo#lwkfqavw#wkfqf#bqfvmsqf`fgfmwfgjp#pjnjobq#wlfpsf`jbooz#jmtfjdkw9#alog8jp#`boofg#wkf`lnsvwbwjlmbojmgj`bwf#wkbwqfpwqj`wfg#wl\n?nfwb#mbnf>!bqf#wzsj`booz`lmeoj`w#tjwkKltfufq/#wkf#Bm#f{bnsof#le`lnsbqfg#tjwkrvbmwjwjfp#leqbwkfq#wkbm#b`lmpwfoobwjlmmf`fppbqz#elqqfslqwfg#wkbwpsf`jej`bwjlmslojwj`bo#bmg%maps8%maps8?qfefqfm`fp#wlwkf#pbnf#zfbqDlufqmnfmw#ledfmfqbwjlm#lekbuf#mlw#affmpfufqbo#zfbqp`lnnjwnfmw#wl\n\n?vo#`obpp>!ujpvbojybwjlm2:wk#`fmwvqz/sqb`wjwjlmfqpwkbw#kf#tlvogbmg#`lmwjmvfgl``vsbwjlm#lejp#gfejmfg#bp`fmwqf#le#wkfwkf#bnlvmw#le=?gju#pwzof>!frvjubofmw#legjeefqfmwjbwfaqlvdkw#balvwnbqdjm.ofew9#bvwlnbwj`boozwklvdkw#le#bpPlnf#le#wkfpf\t?gju#`obpp>!jmsvw#`obpp>!qfsob`fg#tjwkjp#lmf#le#wkffgv`bwjlm#bmgjmeovfm`fg#azqfsvwbwjlm#bp\t?nfwb#mbnf>!b``lnnlgbwjlm?,gju=\t?,gju=obqdf#sbqw#leJmpwjwvwf#elqwkf#pl.`boofg#bdbjmpw#wkf#Jm#wkjp#`bpf/tbp#bssljmwfg`objnfg#wl#afKltfufq/#wkjpGfsbqwnfmw#lewkf#qfnbjmjmdfeef`w#lm#wkfsbqwj`vobqoz#gfbo#tjwk#wkf\t?gju#pwzof>!bonlpw#botbzpbqf#`vqqfmwozf{sqfppjlm#leskjolplskz#leelq#nlqf#wkbm`jujojybwjlmplm#wkf#jpobmgpfof`wfgJmgf{`bm#qfpvow#jm!#ubovf>!!#,=wkf#pwqv`wvqf#,=?,b=?,gju=Nbmz#le#wkfpf`bvpfg#az#wkfle#wkf#Vmjwfgpsbm#`obpp>!n`bm#af#wqb`fgjp#qfobwfg#wlaf`bnf#lmf#lejp#eqfrvfmwozojujmd#jm#wkfwkflqfwj`boozElooltjmd#wkfQfulovwjlmbqzdlufqmnfmw#jmjp#gfwfqnjmfgwkf#slojwj`bojmwqlgv`fg#jmpveej`jfmw#wlgfp`qjswjlm!=pklqw#pwlqjfppfsbqbwjlm#lebp#wl#tkfwkfqhmltm#elq#jwptbp#jmjwjboozgjpsobz9aol`hjp#bm#f{bnsofwkf#sqjm`jsbo`lmpjpwp#le#bqf`ldmjyfg#bp,algz=?,kwno=b#pvapwbmwjboqf`lmpwqv`wfgkfbg#le#pwbwfqfpjpwbm`f#wlvmgfqdqbgvbwfWkfqf#bqf#wtldqbujwbwjlmbobqf#gfp`qjafgjmwfmwjlmboozpfqufg#bp#wkf`obpp>!kfbgfqlsslpjwjlm#wlevmgbnfmwboozglnjmbwfg#wkfbmg#wkf#lwkfqboojbm`f#tjwktbp#elq`fg#wlqfpsf`wjufoz/bmg#slojwj`bojm#pvsslqw#lesflsof#jm#wkf13wk#`fmwvqz-bmg#svaojpkfgolbg@kbqwafbwwl#vmgfqpwbmgnfnafq#pwbwfpfmujqlmnfmwboejqpw#kboe#le`lvmwqjfp#bmgbq`kjwf`wvqboaf#`lmpjgfqfg`kbqb`wfqjyfg`ofbqJmwfqubobvwklqjwbwjufEfgfqbwjlm#letbp#pv``ffgfgbmg#wkfqf#bqfb#`lmpfrvfm`fwkf#Sqfpjgfmwbopl#jm`ovgfgeqff#plewtbqfpv``fppjlm#legfufolsfg#wkftbp#gfpwqlzfgbtbz#eqln#wkf8\t?,p`qjsw=\t?bowklvdk#wkfzelooltfg#az#bnlqf#sltfqevoqfpvowfg#jm#bVmjufqpjwz#leKltfufq/#nbmzwkf#sqfpjgfmwKltfufq/#plnfjp#wklvdkw#wlvmwjo#wkf#fmgtbp#bmmlvm`fgbqf#jnslqwbmwbopl#jm`ovgfp=?jmsvw#wzsf>wkf#`fmwfq#le#GL#MLW#BOWFQvpfg#wl#qfefqwkfnfp,<plqw>wkbw#kbg#affmwkf#abpjp#elqkbp#gfufolsfgjm#wkf#pvnnfq`lnsbqbwjufozgfp`qjafg#wkfpv`k#bp#wklpfwkf#qfpvowjmdjp#jnslppjaofubqjlvp#lwkfqPlvwk#Beqj`bmkbuf#wkf#pbnffeef`wjufmfppjm#tkj`k#`bpf8#wf{w.bojdm9pwqv`wvqf#bmg8#ab`hdqlvmg9qfdbqgjmd#wkfpvsslqwfg#wkfjp#bopl#hmltmpwzof>!nbqdjmjm`ovgjmd#wkfabkbpb#Nfobzvmlqph#alhn/Iomlqph#mzmlqphpolufm)M(ajmbjmwfqmb`jlmbo`bojej`b`j/_m`lnvmj`b`j/_m`lmpwqv``j/_m!=?gju#`obpp>!gjpbnajdvbwjlmGlnbjmMbnf$/#$bgnjmjpwqbwjlmpjnvowbmflvpozwqbmpslqwbwjlmJmwfqmbwjlmbo#nbqdjm.alwwln9qfpslmpjajojwz?"Xfmgje^..=\t?,=?nfwb#mbnf>!jnsofnfmwbwjlmjmeqbpwqv`wvqfqfsqfpfmwbwjlmalqgfq.alwwln9?,kfbg=\t?algz=>kwws&0B&1E&1E?elqn#nfwklg>!nfwklg>!slpw!#,ebuj`lm-j`l!#~*8\t?,p`qjsw=\t-pfwBwwqjavwf+Bgnjmjpwqbwjlm>#mft#Bqqbz+*8?"Xfmgje^..=\x0e\tgjpsobz9aol`h8Vmelqwvmbwfoz/!=%maps8?,gju=,ebuj`lm-j`l!=>$pwzofpkffw$#jgfmwjej`bwjlm/#elq#f{bnsof/?oj=?b#kqfe>!,bm#bowfqmbwjufbp#b#qfpvow#lesw!=?,p`qjsw=\twzsf>!pvanjw!#\t+evm`wjlm+*#xqf`lnnfmgbwjlmelqn#b`wjlm>!,wqbmpelqnbwjlmqf`lmpwqv`wjlm-pwzof-gjpsobz#B``lqgjmd#wl#kjggfm!#mbnf>!bolmd#tjwk#wkfgl`vnfmw-algz-bssql{jnbwfoz#@lnnvmj`bwjlmpslpw!#b`wjlm>!nfbmjmd#%rvlw8..?"Xfmgje^..=Sqjnf#Njmjpwfq`kbqb`wfqjpwj`?,b=#?b#`obpp>wkf#kjpwlqz#le#lmnlvpflufq>!wkf#dlufqmnfmwkqfe>!kwwsp9,,tbp#lqjdjmbooztbp#jmwqlgv`fg`obppjej`bwjlmqfsqfpfmwbwjufbqf#`lmpjgfqfg?"Xfmgje^..=\t\tgfsfmgp#lm#wkfVmjufqpjwz#le#jm#`lmwqbpw#wl#sob`fklogfq>!jm#wkf#`bpf#lejmwfqmbwjlmbo#`lmpwjwvwjlmbopwzof>!alqgfq.9#evm`wjlm+*#xAf`bvpf#le#wkf.pwqj`w-gwg!=\t?wbaof#`obpp>!b``lnsbmjfg#azb``lvmw#le#wkf?p`qjsw#pq`>!,mbwvqf#le#wkf#wkf#sflsof#jm#jm#bggjwjlm#wlp*8#ip-jg#>#jg!#tjgwk>!233&!qfdbqgjmd#wkf#Qlnbm#@bwkloj`bm#jmgfsfmgfmwelooltjmd#wkf#-dje!#tjgwk>!2wkf#elooltjmd#gjp`qjnjmbwjlmbq`kbfloldj`bosqjnf#njmjpwfq-ip!=?,p`qjsw=`lnajmbwjlm#le#nbqdjmtjgwk>!`qfbwfFofnfmw+t-bwwb`kFufmw+?,b=?,wg=?,wq=pq`>!kwwsp9,,bJm#sbqwj`vobq/#bojdm>!ofew!#@yf`k#Qfsvaoj`Vmjwfg#Hjmdgln`lqqfpslmgfm`f`lm`ovgfg#wkbw-kwno!#wjwof>!+evm`wjlm#+*#x`lnfp#eqln#wkfbssoj`bwjlm#le?psbm#`obpp>!pafojfufg#wl#affnfmw+$p`qjsw$?,b=\t?,oj=\t?ojufqz#gjeefqfmw=?psbm#`obpp>!lswjlm#ubovf>!+bopl#hmltm#bp\n?oj=?b#kqfe>!=?jmsvw#mbnf>!pfsbqbwfg#eqlnqfefqqfg#wl#bp#ubojdm>!wls!=elvmgfq#le#wkfbwwfnswjmd#wl#`bqalm#gjl{jgf\t\t?gju#`obpp>!`obpp>!pfbq`k.,algz=\t?,kwno=lsslqwvmjwz#wl`lnnvmj`bwjlmp?,kfbg=\x0e\t?algz#pwzof>!tjgwk9Wj\rVSmd#Uj\rWkw`kbmdfp#jm#wkfalqgfq.`lolq9 3!#alqgfq>!3!#?,psbm=?,gju=?tbp#gjp`lufqfg!#wzsf>!wf{w!#*8\t?,p`qjsw=\t\tGfsbqwnfmw#le#f``ofpjbpwj`bowkfqf#kbp#affmqfpvowjmd#eqln?,algz=?,kwno=kbp#mfufq#affmwkf#ejqpw#wjnfjm#qfpslmpf#wlbvwlnbwj`booz#?,gju=\t\t?gju#jtbp#`lmpjgfqfgsfq`fmw#le#wkf!#,=?,b=?,gju=`loof`wjlm#le#gfp`fmgfg#eqlnpf`wjlm#le#wkfb``fsw.`kbqpfwwl#af#`lmevpfgnfnafq#le#wkf#sbggjmd.qjdkw9wqbmpobwjlm#lejmwfqsqfwbwjlm#kqfe>$kwws9,,tkfwkfq#lq#mlwWkfqf#bqf#boplwkfqf#bqf#nbmzb#pnboo#mvnafqlwkfq#sbqwp#lejnslppjaof#wl##`obpp>!avwwlmol`bwfg#jm#wkf-#Kltfufq/#wkfbmg#fufmwvboozBw#wkf#fmg#le#af`bvpf#le#jwpqfsqfpfmwp#wkf?elqn#b`wjlm>!#nfwklg>!slpw!jw#jp#slppjaofnlqf#ojhfoz#wlbm#jm`qfbpf#jmkbuf#bopl#affm`lqqfpslmgp#wlbmmlvm`fg#wkbwbojdm>!qjdkw!=nbmz#`lvmwqjfpelq#nbmz#zfbqpfbqojfpw#hmltmaf`bvpf#jw#tbpsw!=?,p`qjsw=\x0e#ubojdm>!wls!#jmkbajwbmwp#leelooltjmd#zfbq\x0e\t?gju#`obpp>!njoojlm#sflsof`lmwqlufqpjbo#`lm`fqmjmd#wkfbqdvf#wkbw#wkfdlufqmnfmw#bmgb#qfefqfm`f#wlwqbmpefqqfg#wlgfp`qjajmd#wkf#pwzof>!`lolq9bowklvdk#wkfqfafpw#hmltm#elqpvanjw!#mbnf>!nvowjsoj`bwjlmnlqf#wkbm#lmf#qf`ldmjwjlm#le@lvm`jo#le#wkffgjwjlm#le#wkf##?nfwb#mbnf>!Fmwfqwbjmnfmw#btbz#eqln#wkf#8nbqdjm.qjdkw9bw#wkf#wjnf#lejmufpwjdbwjlmp`lmmf`wfg#tjwkbmg#nbmz#lwkfqbowklvdk#jw#jpafdjmmjmd#tjwk#?psbm#`obpp>!gfp`fmgbmwp#le?psbm#`obpp>!j#bojdm>!qjdkw!?,kfbg=\t?algz#bpsf`wp#le#wkfkbp#pjm`f#affmFvqlsfbm#Vmjlmqfnjmjp`fmw#lenlqf#gjeej`vowUj`f#Sqfpjgfmw`lnslpjwjlm#lesbppfg#wkqlvdknlqf#jnslqwbmwelmw.pjyf922s{f{sobmbwjlm#lewkf#`lm`fsw#letqjwwfm#jm#wkf\n?psbm#`obpp>!jp#lmf#le#wkf#qfpfnaobm`f#wllm#wkf#dqlvmgptkj`k#`lmwbjmpjm`ovgjmd#wkf#gfejmfg#az#wkfsvaoj`bwjlm#lenfbmp#wkbw#wkflvwpjgf#le#wkfpvsslqw#le#wkf?jmsvw#`obpp>!?psbm#`obpp>!w+Nbwk-qbmgln+*nlpw#sqlnjmfmwgfp`qjswjlm#le@lmpwbmwjmlsoftfqf#svaojpkfg?gju#`obpp>!pfbssfbqp#jm#wkf2!#kfjdkw>!2!#nlpw#jnslqwbmwtkj`k#jm`ovgfptkj`k#kbg#affmgfpwqv`wjlm#lewkf#slsvobwjlm\t\n?gju#`obpp>!slppjajojwz#leplnfwjnfp#vpfgbssfbq#wl#kbufpv``fpp#le#wkfjmwfmgfg#wl#afsqfpfmw#jm#wkfpwzof>!`ofbq9a\x0e\t?,p`qjsw=\x0e\t?tbp#elvmgfg#jmjmwfqujft#tjwk\\jg!#`lmwfmw>!`bsjwbo#le#wkf\x0e\t?ojmh#qfo>!pqfofbpf#le#wkfsljmw#lvw#wkbw{NOKwwsQfrvfpwbmg#pvapfrvfmwpf`lmg#obqdfpwufqz#jnslqwbmwpsf`jej`bwjlmppvqeb`f#le#wkfbssojfg#wl#wkfelqfjdm#sloj`z\\pfwGlnbjmMbnffpwbaojpkfg#jmjp#afojfufg#wlJm#bggjwjlm#wlnfbmjmd#le#wkfjp#mbnfg#bewfqwl#sqlwf`w#wkfjp#qfsqfpfmwfgGf`obqbwjlm#lenlqf#feej`jfmw@obppjej`bwjlmlwkfq#elqnp#lekf#qfwvqmfg#wl?psbm#`obpp>!`sfqelqnbm`f#le+evm`wjlm+*#x\x0eje#bmg#lmoz#jeqfdjlmp#le#wkfofbgjmd#wl#wkfqfobwjlmp#tjwkVmjwfg#Mbwjlmppwzof>!kfjdkw9lwkfq#wkbm#wkfzsf!#`lmwfmw>!Bppl`jbwjlm#le\t?,kfbg=\t?algzol`bwfg#lm#wkfjp#qfefqqfg#wl+jm`ovgjmd#wkf`lm`fmwqbwjlmpwkf#jmgjujgvbobnlmd#wkf#nlpwwkbm#bmz#lwkfq,=\t?ojmh#qfo>!#qfwvqm#ebopf8wkf#svqslpf#lewkf#bajojwz#wl8`lolq9 eee~\t-\t?psbm#`obpp>!wkf#pvaif`w#legfejmjwjlmp#le=\x0e\t?ojmh#qfo>!`objn#wkbw#wkfkbuf#gfufolsfg?wbaof#tjgwk>!`fofaqbwjlm#leElooltjmd#wkf#wl#gjpwjmdvjpk?psbm#`obpp>!awbhfp#sob`f#jmvmgfq#wkf#mbnfmlwfg#wkbw#wkf=?"Xfmgje^..=\tpwzof>!nbqdjm.jmpwfbg#le#wkfjmwqlgv`fg#wkfwkf#sql`fpp#lejm`qfbpjmd#wkfgjeefqfm`fp#jmfpwjnbwfg#wkbwfpsf`jbooz#wkf,gju=?gju#jg>!tbp#fufmwvboozwkqlvdklvw#kjpwkf#gjeefqfm`fplnfwkjmd#wkbwpsbm=?,psbm=?,pjdmjej`bmwoz#=?,p`qjsw=\x0e\t\x0e\tfmujqlmnfmwbo#wl#sqfufmw#wkfkbuf#affm#vpfgfpsf`jbooz#elqvmgfqpwbmg#wkfjp#fppfmwjbooztfqf#wkf#ejqpwjp#wkf#obqdfpwkbuf#affm#nbgf!#pq`>!kwws9,,jmwfqsqfwfg#bppf`lmg#kboe#le`qloojmd>!ml!#jp#`lnslpfg#leJJ/#Kloz#Qlnbmjp#f{sf`wfg#wlkbuf#wkfjq#ltmgfejmfg#bp#wkfwqbgjwjlmbooz#kbuf#gjeefqfmwbqf#lewfm#vpfgwl#fmpvqf#wkbwbdqffnfmw#tjwk`lmwbjmjmd#wkfbqf#eqfrvfmwozjmelqnbwjlm#lmf{bnsof#jp#wkfqfpvowjmd#jm#b?,b=?,oj=?,vo=#`obpp>!ellwfqbmg#fpsf`jboozwzsf>!avwwlm!#?,psbm=?,psbm=tkj`k#jm`ovgfg=\t?nfwb#mbnf>!`lmpjgfqfg#wkf`bqqjfg#lvw#azKltfufq/#jw#jpaf`bnf#sbqw#lejm#qfobwjlm#wlslsvobq#jm#wkfwkf#`bsjwbo#letbp#leej`jbooztkj`k#kbp#affmwkf#Kjpwlqz#lebowfqmbwjuf#wlgjeefqfmw#eqlnwl#pvsslqw#wkfpvddfpwfg#wkbwjm#wkf#sql`fpp##?gju#`obpp>!wkf#elvmgbwjlmaf`bvpf#le#kjp`lm`fqmfg#tjwkwkf#vmjufqpjwzlsslpfg#wl#wkfwkf#`lmwf{w#le?psbm#`obpp>!swf{w!#mbnf>!r!\n\n?gju#`obpp>!wkf#p`jfmwjej`qfsqfpfmwfg#aznbwkfnbwj`jbmpfof`wfg#az#wkfwkbw#kbuf#affm=?gju#`obpp>!`gju#jg>!kfbgfqjm#sbqwj`vobq/`lmufqwfg#jmwl*8\t?,p`qjsw=\t?skjolplskj`bo#pqsphlkqubwphjwj\rVSmd#Uj\rWkw<L=o=m=m<V<T<U=l=o=m=m<V<T<Ujmufpwjdb`j/_msbqwj`jsb`j/_m<V<R=n<R=l=g<Y<R<]<W<\\=m=n<T<V<R=n<R=l=g<U=k<Y<W<R<^<Y<V=m<T=m=n<Y<P=g<q<R<^<R=m=n<T<V<R=n<R=l=g=i<R<]<W<\\=m=n=`<^=l<Y<P<Y<Q<T<V<R=n<R=l<\\=c=m<Y<_<R<X<Q=c=m<V<\\=k<\\=n=`<Q<R<^<R=m=n<T<O<V=l<\\<T<Q=g<^<R<S=l<R=m=g<V<R=n<R=l<R<U=m<X<Y<W<\\=n=`<S<R<P<R=e=`=b=m=l<Y<X=m=n<^<R<]=l<\\<[<R<P=m=n<R=l<R<Q=g=o=k<\\=m=n<T<Y=n<Y=k<Y<Q<T<Y<\x7f<W<\\<^<Q<\\=c<T=m=n<R=l<T<T=m<T=m=n<Y<P<\\=l<Y=d<Y<Q<T=c<M<V<\\=k<\\=n=`<S<R=a=n<R<P=o=m<W<Y<X=o<Y=n=m<V<\\<[<\\=n=`=n<R<^<\\=l<R<^<V<R<Q<Y=k<Q<R=l<Y=d<Y<Q<T<Y<V<R=n<R=l<R<Y<R=l<_<\\<Q<R<^<V<R=n<R=l<R<P<L<Y<V<W<\\<P<\\4K5h5i5j4F4C5e5i5j4F4C5f4K4F4K5h5i5d4Z5d4U4K5h4D4]4K5i4@4K5h5i5d4K5n4U4K5h4]4_4K4J5h5i4X4K4]5o4K4F4K5h4O4U4Z4K4M4K5h4]5f4K4Z4E4K5h4F4Y5i5f5i4K5h4K4U4Z4K4M4K5h5j4F4K4J4@4K5h4O5h4U4K4D4K5h4F4_4@5f5h4K5h4O5n4_4K5i4K5h4Z4V4[4K4F4K5h5m5f4C5f5d4K5h4F4]4A5f4D4K5h4@4C5f4C4E4K5h4F4U5h5f5i4K5h4O4B4D4K4]4K5h4K5m5h4K5i4K5h4O5m5h4K5i4K5h4F4K4]5f4B4K5h4F5n5j5f4E4K5h4K5h4U4K4D4K5h4B5d4K4[4]4K5h5i4@4F5i4U4K5h4C5f5o5d4]4K5h4_5f4K4A4E4U4D4C4K5h5h5k4K5h4F4]4D5f4E4K5h4]5d4K4D4[4K5h4O4C4D5f4E4K5h4K4B4D4K4]4K5h5i4F4A4C4E4K5h4K4V4K5j5f`vqplq9sljmwfq8?,wjwof=\t?nfwb#!#kqfe>!kwws9,,!=?psbm#`obpp>!nfnafqp#le#wkf#tjmglt-ol`bwjlmufqwj`bo.bojdm9,b=#\x7f#?b#kqfe>!?"gl`wzsf#kwno=nfgjb>!p`qffm!#?lswjlm#ubovf>!ebuj`lm-j`l!#,=\t\n\n?gju#`obpp>!`kbqb`wfqjpwj`p!#nfwklg>!dfw!#,algz=\t?,kwno=\tpklqw`vw#j`lm!#gl`vnfmw-tqjwf+sbggjmd.alwwln9qfsqfpfmwbwjufppvanjw!#ubovf>!bojdm>!`fmwfq!#wkqlvdklvw#wkf#p`jfm`f#ej`wjlm\t##?gju#`obpp>!pvanjw!#`obpp>!lmf#le#wkf#nlpw#ubojdm>!wls!=?tbp#fpwbaojpkfg*8\x0e\t?,p`qjsw=\x0e\tqfwvqm#ebopf8!=*-pwzof-gjpsobzaf`bvpf#le#wkf#gl`vnfmw-`llhjf?elqn#b`wjlm>!,~algzxnbqdjm938Fm`z`olsfgjb#leufqpjlm#le#wkf#-`qfbwfFofnfmw+mbnf!#`lmwfmw>!?,gju=\t?,gju=\t\tbgnjmjpwqbwjuf#?,algz=\t?,kwno=kjpwlqz#le#wkf#!=?jmsvw#wzsf>!slqwjlm#le#wkf#bp#sbqw#le#wkf#%maps8?b#kqfe>!lwkfq#`lvmwqjfp!=\t?gju#`obpp>!?,psbm=?,psbm=?Jm#lwkfq#tlqgp/gjpsobz9#aol`h8`lmwqlo#le#wkf#jmwqlgv`wjlm#le,=\t?nfwb#mbnf>!bp#tfoo#bp#wkf#jm#qf`fmw#zfbqp\x0e\t\n?gju#`obpp>!?,gju=\t\n?,gju=\tjmpsjqfg#az#wkfwkf#fmg#le#wkf#`lnsbwjaof#tjwkaf`bnf#hmltm#bp#pwzof>!nbqdjm9-ip!=?,p`qjsw=?#Jmwfqmbwjlmbo#wkfqf#kbuf#affmDfqnbm#obmdvbdf#pwzof>!`lolq9 @lnnvmjpw#Sbqwz`lmpjpwfmw#tjwkalqgfq>!3!#`foo#nbqdjmkfjdkw>!wkf#nbilqjwz#le!#bojdm>!`fmwfqqfobwfg#wl#wkf#nbmz#gjeefqfmw#Lqwklgl{#@kvq`kpjnjobq#wl#wkf#,=\t?ojmh#qfo>!ptbp#lmf#le#wkf#vmwjo#kjp#gfbwk~*+*8\t?,p`qjsw=lwkfq#obmdvbdfp`lnsbqfg#wl#wkfslqwjlmp#le#wkfwkf#Mfwkfqobmgpwkf#nlpw#`lnnlmab`hdqlvmg9vqo+bqdvfg#wkbw#wkfp`qloojmd>!ml!#jm`ovgfg#jm#wkfMlqwk#Bnfqj`bm#wkf#mbnf#le#wkfjmwfqsqfwbwjlmpwkf#wqbgjwjlmbogfufolsnfmw#le#eqfrvfmwoz#vpfgb#`loof`wjlm#leufqz#pjnjobq#wlpvqqlvmgjmd#wkff{bnsof#le#wkjpbojdm>!`fmwfq!=tlvog#kbuf#affmjnbdf\\`bswjlm#>bwwb`kfg#wl#wkfpvddfpwjmd#wkbwjm#wkf#elqn#le#jmuloufg#jm#wkfjp#gfqjufg#eqlnmbnfg#bewfq#wkfJmwqlgv`wjlm#wlqfpwqj`wjlmp#lm#pwzof>!tjgwk9#`bm#af#vpfg#wl#wkf#`qfbwjlm#lenlpw#jnslqwbmw#jmelqnbwjlm#bmgqfpvowfg#jm#wkf`loobspf#le#wkfWkjp#nfbmp#wkbwfofnfmwp#le#wkftbp#qfsob`fg#azbmbozpjp#le#wkfjmpsjqbwjlm#elqqfdbqgfg#bp#wkfnlpw#pv``fppevohmltm#bp#%rvlw8b#`lnsqfkfmpjufKjpwlqz#le#wkf#tfqf#`lmpjgfqfgqfwvqmfg#wl#wkfbqf#qfefqqfg#wlVmplvq`fg#jnbdf=\t\n?gju#`obpp>!`lmpjpwp#le#wkfpwlsSqlsbdbwjlmjmwfqfpw#jm#wkfbubjobajojwz#lebssfbqp#wl#kbuffof`wqlnbdmfwj`fmbaofPfquj`fp+evm`wjlm#le#wkfJw#jp#jnslqwbmw?,p`qjsw=?,gju=evm`wjlm+*xubq#qfobwjuf#wl#wkfbp#b#qfpvow#le#wkf#slpjwjlm#leElq#f{bnsof/#jm#nfwklg>!slpw!#tbp#elooltfg#az%bns8ngbpk8#wkfwkf#bssoj`bwjlmip!=?,p`qjsw=\x0e\tvo=?,gju=?,gju=bewfq#wkf#gfbwktjwk#qfpsf`w#wlpwzof>!sbggjmd9jp#sbqwj`vobqozgjpsobz9jmojmf8#wzsf>!pvanjw!#jp#gjujgfg#jmwl\bTA\nzk#+\vBl\bQ\x7f*qfpslmpbajojgbgbgnjmjpwqb`j/_mjmwfqmb`jlmbofp`lqqfpslmgjfmwf\fHe\fHF\fHC\fIg\fH{\fHF\fIn\fH\\\fIa\fHY\fHU\fHB\fHR\fH\\\fIk\fH^\fIg\fH{\fIg\fHn\fHv\fIm\fHD\fHR\fHY\fH^\fIk\fHy\fHS\fHD\fHT\fH\\\fHy\fHR\fH\\\fHF\fIm\fH^\fHS\fHT\fHz\fIg\fHp\fIk\fHn\fHv\fHR\fHU\fHS\fHc\fHA\fIk\fHp\fIk\fHn\fHZ\fHR\fHB\fHS\fH^\fHU\fHB\fHR\fH\\\fIl\fHp\fHR\fH{\fH\\\fHO\fH@\fHD\fHR\fHD\fIk\fHy\fIm\fHB\fHR\fH\\\fH@\fIa\fH^\fIe\fH{\fHB\fHR\fH^\fHS\fHy\fHB\fHU\fHS\fH^\fHR\fHF\fIo\fH[\fIa\fHL\fH@\fHN\fHP\fHH\fIk\fHA\fHR\fHp\fHF\fHR\fHy\fIa\fH^\fHS\fHy\fHs\fIa\fH\\\fIk\fHD\fHz\fHS\fH^\fHR\fHG\fHJ\fI`\fH\\\fHR\fHD\fHB\fHR\fHB\fH^\fIk\fHB\fHH\fHJ\fHR\fHD\fH@\fHR\fHp\fHR\fH\\\fHY\fHS\fHy\fHR\fHT\fHy\fIa\fHC\fIg\fHn\fHv\fHR\fHU\fHH\fIk\fHF\fHU\fIm\fHm\fHv\fH@\fHH\fHR\fHC\fHR\fHT\fHn\fHY\fHR\fHJ\fHJ\fIk\fHz\fHD\fIk\fHF\fHS\fHw\fH^\fIk\fHY\fHS\fHZ\fIk\fH[\fH\\\fHR\fHp\fIa\fHC\fHe\fHH\fIa\fHH\fH\\\fHB\fIm\fHn\fH@\fHd\fHJ\fIg\fHD\fIg\fHn\fHe\fHF\fHy\fH\\\fHO\fHF\fHN\fHP\fIk\fHn\fHT\fIa\fHI\fHS\fHH\fHG\fHS\fH^\fIa\fHB\fHB\fIm\fHz\fIa\fHC\fHi\fHv\fIa\fHw\fHR\fHw\fIn\fHs\fHH\fIl\fHT\fHn\fH{\fIl\fHH\fHp\fHR\fHc\fH{\fHR\fHY\fHS\fHA\fHR\fH{\fHt\fHO\fIa\fHs\fIk\fHJ\fIn\fHT\fH\\\fIk\fHJ\fHS\fHD\fIg\fHn\fHU\fHH\fIa\fHC\fHR\fHT\fIk\fHy\fIa\fHT\fH{\fHR\fHn\fHK\fIl\fHY\fHS\fHZ\fIa\fHY\fH\\\fHR\fHH\fIk\fHn\fHJ\fId\fHs\fIa\fHT\fHD\fHy\fIa\fHZ\fHR\fHT\fHR\fHB\fHD\fIk\fHi\fHJ\fHR\fH^\fHH\fH@\fHS\fHp\fH^\fIl\fHF\fIm\fH\\\fIn\fH[\fHU\fHS\fHn\fHJ\fIl\fHB\fHS\fHH\fIa\fH\\\fHy\fHY\fHS\fHH\fHR\fH\\\fIm\fHF\fHC\fIk\fHT\fIa\fHI\fHR\fHD\fHy\fH\\\fIg\fHM\fHP\fHB\fIm\fHy\fIa\fHH\fHC\fIg\fHp\fHD\fHR\fHy\fIo\fHF\fHC\fHR\fHF\fIg\fHT\fIa\fHs\fHt\fH\\\fIk\fH^\fIn\fHy\fHR\fH\\\fIa\fHC\fHY\fHS\fHv\fHR\fH\\\fHT\fIn\fHv\fHD\fHR\fHB\fIn\fH^\fIa\fHC\fHJ\fIk\fHz\fIk\fHn\fHU\fHB\fIk\fHZ\fHR\fHT\fIa\fHy\fIn\fH^\fHB\fId\fHn\fHD\fIk\fHH\fId\fHC\fHR\fH\\\fHp\fHS\fHT\fHy\fIkqpp({no!#wjwof>!.wzsf!#`lmwfmw>!wjwof!#`lmwfmw>!bw#wkf#pbnf#wjnf-ip!=?,p`qjsw=\t?!#nfwklg>!slpw!#?,psbm=?,b=?,oj=ufqwj`bo.bojdm9w,irvfqz-njm-ip!=-`oj`h+evm`wjlm+#pwzof>!sbggjmd.~*+*8\t?,p`qjsw=\t?,psbm=?b#kqfe>!?b#kqfe>!kwws9,,*8#qfwvqm#ebopf8wf{w.gf`lqbwjlm9#p`qloojmd>!ml!#alqgfq.`loobspf9bppl`jbwfg#tjwk#Abkbpb#JmglmfpjbFmdojpk#obmdvbdf?wf{w#{no9psb`f>-dje!#alqgfq>!3!?,algz=\t?,kwno=\tlufqeolt9kjggfm8jnd#pq`>!kwws9,,bggFufmwOjpwfmfqqfpslmpjaof#elq#p-ip!=?,p`qjsw=\t,ebuj`lm-j`l!#,=lsfqbwjmd#pzpwfn!#pwzof>!tjgwk92wbqdfw>!\\aobmh!=Pwbwf#Vmjufqpjwzwf{w.bojdm9ofew8\tgl`vnfmw-tqjwf+/#jm`ovgjmd#wkf#bqlvmg#wkf#tlqog*8\x0e\t?,p`qjsw=\x0e\t?!#pwzof>!kfjdkw98lufqeolt9kjggfmnlqf#jmelqnbwjlmbm#jmwfqmbwjlmbob#nfnafq#le#wkf#lmf#le#wkf#ejqpw`bm#af#elvmg#jm#?,gju=\t\n\n?,gju=\tgjpsobz9#mlmf8!=!#,=\t?ojmh#qfo>!\t##+evm`wjlm+*#xwkf#26wk#`fmwvqz-sqfufmwGfebvow+obqdf#mvnafq#le#Azybmwjmf#Fnsjqf-isd\x7fwkvna\x7fofew\x7fubpw#nbilqjwz#lenbilqjwz#le#wkf##bojdm>!`fmwfq!=Vmjufqpjwz#Sqfppglnjmbwfg#az#wkfPf`lmg#Tlqog#Tbqgjpwqjavwjlm#le#pwzof>!slpjwjlm9wkf#qfpw#le#wkf#`kbqb`wfqjyfg#az#qfo>!mleloolt!=gfqjufp#eqln#wkfqbwkfq#wkbm#wkf#b#`lnajmbwjlm#lepwzof>!tjgwk9233Fmdojpk.psfbhjmd`lnsvwfq#p`jfm`falqgfq>!3!#bow>!wkf#f{jpwfm`f#leGfnl`qbwj`#Sbqwz!#pwzof>!nbqdjm.Elq#wkjp#qfbplm/-ip!=?,p`qjsw=\t\npAzWbdMbnf+p*X3^ip!=?,p`qjsw=\x0e\t?-ip!=?,p`qjsw=\x0e\tojmh#qfo>!j`lm!#$#bow>$$#`obpp>$elqnbwjlm#le#wkfufqpjlmp#le#wkf#?,b=?,gju=?,gju=,sbdf=\t##?sbdf=\t?gju#`obpp>!`lmwaf`bnf#wkf#ejqpwabkbpb#Jmglmfpjbfmdojpk#+pjnsof*"y"W"W"["Q"U"V"@=i=l<^<\\=n=m<V<T<V<R<P<S<\\<Q<T<T=c<^<W=c<Y=n=m=c<x<R<]<\\<^<T=n=`=k<Y<W<R<^<Y<V<\\=l<\\<[<^<T=n<T=c<t<Q=n<Y=l<Q<Y=n<r=n<^<Y=n<T=n=`<Q<\\<S=l<T<P<Y=l<T<Q=n<Y=l<Q<Y=n<V<R=n<R=l<R<_<R=m=n=l<\\<Q<T=j=g<V<\\=k<Y=m=n<^<Y=o=m<W<R<^<T=c=i<S=l<R<]<W<Y<P=g<S<R<W=o=k<T=n=`=c<^<W=c=b=n=m=c<Q<\\<T<]<R<W<Y<Y<V<R<P<S<\\<Q<T=c<^<Q<T<P<\\<Q<T<Y=m=l<Y<X=m=n<^<\\4K5h5i5d4K4Z5f4U4K5h4]4J5f4_5f4E4K5h4K5j4F5n4K5h5i4X4K4]5o4K4F5o4K5h4_5f4K4]4K4F4K5h5i5o4F5d4D4E4K5h4_4U5d4C5f4E4K4A4Y4K4J5f4K4F4K5h4U4K5h5i5f4E4K5h4Y5d4F5f4K4F4K5h4K5j4F4]5j4F4K5h4F4Y4K5i5f5i4K5h4I4_5h4K5i5f4K5h5i4X4K4]5o4E4K5h5i4]4J5f4K4Fqlalwp!#`lmwfmw>!?gju#jg>!ellwfq!=wkf#Vmjwfg#Pwbwfp?jnd#pq`>!kwws9,,-isd\x7fqjdkw\x7fwkvna\x7f-ip!=?,p`qjsw=\x0e\t?ol`bwjlm-sqlwl`loeqbnfalqgfq>!3!#p!#,=\t?nfwb#mbnf>!?,b=?,gju=?,gju=?elmw.tfjdkw9alog8%rvlw8#bmg#%rvlw8gfsfmgjmd#lm#wkf#nbqdjm938sbggjmd9!#qfo>!mleloolt!#Sqfpjgfmw#le#wkf#wtfmwjfwk#`fmwvqzfujpjlm=\t##?,sbdfJmwfqmfw#F{solqfqb-bpzm`#>#wqvf8\x0e\tjmelqnbwjlm#balvw?gju#jg>!kfbgfq!=!#b`wjlm>!kwws9,,?b#kqfe>!kwwsp9,,?gju#jg>!`lmwfmw!?,gju=\x0e\t?,gju=\x0e\t?gfqjufg#eqln#wkf#?jnd#pq`>$kwws9,,b``lqgjmd#wl#wkf#\t?,algz=\t?,kwno=\tpwzof>!elmw.pjyf9p`qjsw#obmdvbdf>!Bqjbo/#Kfoufwj`b/?,b=?psbm#`obpp>!?,p`qjsw=?p`qjsw#slojwj`bo#sbqwjfpwg=?,wq=?,wbaof=?kqfe>!kwws9,,ttt-jmwfqsqfwbwjlm#leqfo>!pwzofpkffw!#gl`vnfmw-tqjwf+$?`kbqpfw>!vwe.;!=\tafdjmmjmd#le#wkf#qfufbofg#wkbw#wkfwfofujpjlm#pfqjfp!#qfo>!mleloolt!=#wbqdfw>!\\aobmh!=`objnjmd#wkbw#wkfkwws&0B&1E&1Ettt-nbmjefpwbwjlmp#leSqjnf#Njmjpwfq#lejmeovfm`fg#az#wkf`obpp>!`ofbqej{!=,gju=\x0e\t?,gju=\x0e\t\x0e\twkqff.gjnfmpjlmbo@kvq`k#le#Fmdobmgle#Mlqwk#@bqlojmbprvbqf#hjolnfwqfp-bggFufmwOjpwfmfqgjpwjm`w#eqln#wkf`lnnlmoz#hmltm#bpSklmfwj`#Boskbafwgf`obqfg#wkbw#wkf`lmwqloofg#az#wkfAfmibnjm#Eqbmhojmqlof.sobzjmd#dbnfwkf#Vmjufqpjwz#lejm#Tfpwfqm#Fvqlsfsfqplmbo#`lnsvwfqSqlif`w#Dvwfmafqdqfdbqgofpp#le#wkfkbp#affm#sqlslpfgwldfwkfq#tjwk#wkf=?,oj=?oj#`obpp>!jm#plnf#`lvmwqjfpnjm-ip!=?,p`qjsw=le#wkf#slsvobwjlmleej`jbo#obmdvbdf?jnd#pq`>!jnbdfp,jgfmwjejfg#az#wkfmbwvqbo#qfplvq`fp`obppjej`bwjlm#le`bm#af#`lmpjgfqfgrvbmwvn#nf`kbmj`pMfufqwkfofpp/#wkfnjoojlm#zfbqp#bdl?,algz=\x0e\t?,kwno=\x0e"y"W"W"["Q"U"V"@\twbhf#bgubmwbdf#lebmg/#b``lqgjmd#wlbwwqjavwfg#wl#wkfNj`qlplew#Tjmgltpwkf#ejqpw#`fmwvqzvmgfq#wkf#`lmwqlogju#`obpp>!kfbgfqpklqwoz#bewfq#wkfmlwbaof#f{`fswjlmwfmp#le#wklvpbmgppfufqbo#gjeefqfmwbqlvmg#wkf#tlqog-qfb`kjmd#njojwbqzjplobwfg#eqln#wkflsslpjwjlm#wl#wkfwkf#Log#WfpwbnfmwBeqj`bm#Bnfqj`bmpjmpfqwfg#jmwl#wkfpfsbqbwf#eqln#wkfnfwqlslojwbm#bqfbnbhfp#jw#slppjaofb`hmltofgdfg#wkbwbqdvbaoz#wkf#nlpwwzsf>!wf{w,`pp!=\twkf#JmwfqmbwjlmboB``lqgjmd#wl#wkf#sf>!wf{w,`pp!#,=\t`ljm`jgf#tjwk#wkfwtl.wkjqgp#le#wkfGvqjmd#wkjp#wjnf/gvqjmd#wkf#sfqjlgbmmlvm`fg#wkbw#kfwkf#jmwfqmbwjlmbobmg#nlqf#qf`fmwozafojfufg#wkbw#wkf`lmp`jlvpmfpp#bmgelqnfqoz#hmltm#bppvqqlvmgfg#az#wkfejqpw#bssfbqfg#jml``bpjlmbooz#vpfgslpjwjlm9baplovwf8!#wbqdfw>!\\aobmh!#slpjwjlm9qfobwjuf8wf{w.bojdm9`fmwfq8ib{,ojap,irvfqz,2-ab`hdqlvmg.`lolq9 wzsf>!bssoj`bwjlm,bmdvbdf!#`lmwfmw>!?nfwb#kwws.frvju>!Sqjub`z#Sloj`z?,b=f+!&0@p`qjsw#pq`>$!#wbqdfw>!\\aobmh!=Lm#wkf#lwkfq#kbmg/-isd\x7fwkvna\x7fqjdkw\x7f1?,gju=?gju#`obpp>!?gju#pwzof>!eolbw9mjmfwffmwk#`fmwvqz?,algz=\x0e\t?,kwno=\x0e\t?jnd#pq`>!kwws9,,p8wf{w.bojdm9`fmwfqelmw.tfjdkw9#alog8#B``lqgjmd#wl#wkf#gjeefqfm`f#afwtffm!#eqbnfalqgfq>!3!#!#pwzof>!slpjwjlm9ojmh#kqfe>!kwws9,,kwno7,ollpf-gwg!=\tgvqjmd#wkjp#sfqjlg?,wg=?,wq=?,wbaof=`olpfoz#qfobwfg#wlelq#wkf#ejqpw#wjnf8elmw.tfjdkw9alog8jmsvw#wzsf>!wf{w!#?psbm#pwzof>!elmw.lmqfbgzpwbwf`kbmdf\n?gju#`obpp>!`ofbqgl`vnfmw-ol`bwjlm-#Elq#f{bnsof/#wkf#b#tjgf#ubqjfwz#le#?"GL@WZSF#kwno=\x0e\t?%maps8%maps8%maps8!=?b#kqfe>!kwws9,,pwzof>!eolbw9ofew8`lm`fqmfg#tjwk#wkf>kwws&0B&1E&1Ettt-jm#slsvobq#`vowvqfwzsf>!wf{w,`pp!#,=jw#jp#slppjaof#wl#Kbqubqg#Vmjufqpjwzwzofpkffw!#kqfe>!,wkf#nbjm#`kbqb`wfqL{elqg#Vmjufqpjwz##mbnf>!hfztlqgp!#`pwzof>!wf{w.bojdm9wkf#Vmjwfg#Hjmdglnefgfqbo#dlufqmnfmw?gju#pwzof>!nbqdjm#gfsfmgjmd#lm#wkf#gfp`qjswjlm#le#wkf?gju#`obpp>!kfbgfq-njm-ip!=?,p`qjsw=gfpwqv`wjlm#le#wkfpojdkwoz#gjeefqfmwjm#b``lqgbm`f#tjwkwfof`lnnvmj`bwjlmpjmgj`bwfp#wkbw#wkfpklqwoz#wkfqfbewfqfpsf`jbooz#jm#wkf#Fvqlsfbm#`lvmwqjfpKltfufq/#wkfqf#bqfpq`>!kwws9,,pwbwj`pvddfpwfg#wkbw#wkf!#pq`>!kwws9,,ttt-b#obqdf#mvnafq#le#Wfof`lnnvmj`bwjlmp!#qfo>!mleloolt!#wKloz#Qlnbm#Fnsfqlqbonlpw#f{`ovpjufoz!#alqgfq>!3!#bow>!Pf`qfwbqz#le#Pwbwf`vonjmbwjmd#jm#wkf@JB#Tlqog#Eb`wallhwkf#nlpw#jnslqwbmwbmmjufqpbqz#le#wkfpwzof>!ab`hdqlvmg.?oj=?fn=?b#kqfe>!,wkf#Bwobmwj`#L`fbmpwqj`woz#psfbhjmd/pklqwoz#afelqf#wkfgjeefqfmw#wzsfp#lewkf#Lwwlnbm#Fnsjqf=?jnd#pq`>!kwws9,,Bm#Jmwqlgv`wjlm#wl`lmpfrvfm`f#le#wkfgfsbqwvqf#eqln#wkf@lmefgfqbwf#Pwbwfpjmgjdfmlvp#sflsofpSql`ffgjmdp#le#wkfjmelqnbwjlm#lm#wkfwkflqjfp#kbuf#affmjmuloufnfmw#jm#wkfgjujgfg#jmwl#wkqffbgib`fmw#`lvmwqjfpjp#qfpslmpjaof#elqgjpplovwjlm#le#wkf`loobalqbwjlm#tjwktjgfoz#qfdbqgfg#bpkjp#`lmwfnslqbqjfpelvmgjmd#nfnafq#leGlnjmj`bm#Qfsvaoj`dfmfqbooz#b``fswfgwkf#slppjajojwz#lebqf#bopl#bubjobaofvmgfq#`lmpwqv`wjlmqfpwlqbwjlm#le#wkfwkf#dfmfqbo#svaoj`jp#bonlpw#fmwjqfozsbppfp#wkqlvdk#wkfkbp#affm#pvddfpwfg`lnsvwfq#bmg#ujgflDfqnbmj`#obmdvbdfp#b``lqgjmd#wl#wkf#gjeefqfmw#eqln#wkfpklqwoz#bewfqtbqgpkqfe>!kwwsp9,,ttt-qf`fmw#gfufolsnfmwAlbqg#le#Gjqf`wlqp?gju#`obpp>!pfbq`k\x7f#?b#kqfe>!kwws9,,Jm#sbqwj`vobq/#wkfNvowjsof#ellwmlwfplq#lwkfq#pvapwbm`fwklvpbmgp#le#zfbqpwqbmpobwjlm#le#wkf?,gju=\x0e\t?,gju=\x0e\t\x0e\t?b#kqfe>!jmgf{-skstbp#fpwbaojpkfg#jmnjm-ip!=?,p`qjsw=\tsbqwj`jsbwf#jm#wkfb#pwqlmd#jmeovfm`fpwzof>!nbqdjm.wls9qfsqfpfmwfg#az#wkfdqbgvbwfg#eqln#wkfWqbgjwjlmbooz/#wkfFofnfmw+!p`qjsw!*8Kltfufq/#pjm`f#wkf,gju=\t?,gju=\t?gju#ofew8#nbqdjm.ofew9sqlwf`wjlm#bdbjmpw38#ufqwj`bo.bojdm9Vmelqwvmbwfoz/#wkfwzsf>!jnbdf,{.j`lm,gju=\t?gju#`obpp>!#`obpp>!`ofbqej{!=?gju#`obpp>!ellwfq\n\n?,gju=\t\n\n?,gju=\twkf#nlwjlm#sj`wvqf<}=f<W<_<\\=l=m<V<T<]=f<W<_<\\=l=m<V<T<H<Y<X<Y=l<\\=j<T<T<Q<Y=m<V<R<W=`<V<R=m<R<R<]=e<Y<Q<T<Y=m<R<R<]=e<Y<Q<T=c<S=l<R<_=l<\\<P<P=g<r=n<S=l<\\<^<T=n=`<]<Y=m<S<W<\\=n<Q<R<P<\\=n<Y=l<T<\\<W=g<S<R<[<^<R<W=c<Y=n<S<R=m<W<Y<X<Q<T<Y=l<\\<[<W<T=k<Q=g=i<S=l<R<X=o<V=j<T<T<S=l<R<_=l<\\<P<P<\\<S<R<W<Q<R=m=n=`=b<Q<\\=i<R<X<T=n=m=c<T<[<]=l<\\<Q<Q<R<Y<Q<\\=m<Y<W<Y<Q<T=c<T<[<P<Y<Q<Y<Q<T=c<V<\\=n<Y<_<R=l<T<T<|<W<Y<V=m<\\<Q<X=l\fHJ\fIa\fHY\fHR\fH\\\fHR\fHB\fId\fHD\fIm\fHi\fH^\fHF\fIa\fH\\\fHJ\fHR\fHD\fHA\fHR\fH\\\fHH\fIl\fHC\fHi\fHD\fIm\fHJ\fIk\fHZ\fHU\fHS\fHD\fIa\fHJ\fIl\fHk\fHn\fHM\fHS\fHC\fHR\fHJ\fHS\fH^\fIa\fH^\fIl\fHi\fHK\fHS\fHy\fHR\fH\\\fHY\fIl\fHM\fHS\fHC\fIg\fHv\fHS\fHs\fIa\fHL\fIk\fHT\fHB\fHR\fHv\fHR\fH\\\fHp\fHn\fHy\fIa\fHZ\fHD\fHJ\fIm\fHD\fHS\fHC\fHR\fHF\fIa\fH\\\fHC\fIg\fH{\fHi\fHD\fIm\fHT\fHR\fH\\\fH}\fHD\fH^\fHR\fHk\fHD\fHF\fHR\fH\\\fIa\fHs\fIl\fHZ\fH\\\fIa\fHH\fIg\fHn\fH^\fIg\fHy\fHT\fHA\fHR\fHG\fHP\fIa\fH^\fId\fHZ\fHZ\fH\\\fIa\fHH\fIk\fHn\fHF\fIa\fH\\\fHJ\fIk\fHZ\fHF\fIa\fH^\fIk\fHC\fH\\\fHy\fIk\fHn\fHJ\fIa\fH\\\fHT\fIa\fHI\fHS\fHH\fHS\fHe\fHH\fIa\fHF\fHR\fHJ\fHe\fHD\fIa\fHU\fIk\fHn\fHv\fHS\fHs\fIa\fHL\fHR\fHC\fHR\fHH\fIa\fH\\\fHR\fHp\fIa\fHC\fHR\fHJ\fHR\fHF\fIm\fH\\\fHR\fHD\fIk\fHp\fIg\fHM\fHP\fIk\fHn\fHi\fHD\fIm\fHY\fHR\fHJ\fHZ\fIa\fH\\\fIk\fHO\fIl\fHZ\fHS\fHy\fIa\fH[\fHR\fHT\fH\\\fHy\fHR\fH\\\fIl\fHT\fHn\fH{\fIa\fH\\\fHU\fHF\fH\\\fHS\fHO\fHR\fHB\fH@\fIa\fH\\\fHR\fHn\fHM\fH@\fHv\fIa\fHv\fIg\fHn\fHe\fHF\fH^\fH@\fIa\fHK\fHB\fHn\fHH\fIa\fH\\\fIl\fHT\fHn\fHF\fH\\\fIa\fHy\fHe\fHB\fIa\fHB\fIl\fHJ\fHB\fHR\fHK\fIa\fHC\fHB\fHT\fHU\fHR\fHC\fHH\fHR\fHZ\fH@\fIa\fHJ\fIg\fHn\fHB\fIl\fHM\fHS\fHC\fHR\fHj\fHd\fHF\fIl\fHc\fH^\fHB\fIg\fH@\fHR\fHk\fH^\fHT\fHn\fHz\fIa\fHC\fHR\fHj\fHF\fH\\\fIk\fHZ\fHD\fHi\fHD\fIm\fH@\fHn\fHK\fH@\fHR\fHp\fHP\fHR\fH\\\fHD\fHY\fIl\fHD\fHH\fHB\fHF\fIa\fH\\\fHB\fIm\fHz\fHF\fIa\fH\\\fHZ\fIa\fHD\fHF\fH\\\fHS\fHY\fHR\fH\\\fHD\fIm\fHy\fHT\fHR\fHD\fHT\fHB\fH\\\fIa\fHI\fHD\fHj\fHC\fIg\fHp\fHS\fHH\fHT\fIg\fHB\fHY\fHR\fH\\4K5h5i4X4K4]5o4K4F4K5h5i5j4F4C5f4K4F4K5h5o5i4D5f5d4F4]4K5h5i4X4K5k4C4K4F4U4C4C4K5h4^5d4K4]4U4C4C4K5h4]4C5d4C4K5h4I4_5h4K5i5f4E4K5h5m5d4F5d4X5d4D4K5h5i4_4K4D5n4K4F4K5h5i4U5h5d5i4K4F4K5h5i4_5h4_5h4K4F4K5h4@4]4K5m5f5o4_4K5h4K4_5h4K5i5f4E4K5h4K4F4Y4K5h4K4Fhfztlqgp!#`lmwfmw>!t0-lqd,2:::,{kwno!=?b#wbqdfw>!\\aobmh!#wf{w,kwno8#`kbqpfw>!#wbqdfw>!\\aobmh!=?wbaof#`foosbggjmd>!bvwl`lnsofwf>!lee!#wf{w.bojdm9#`fmwfq8wl#obpw#ufqpjlm#az#ab`hdqlvmg.`lolq9# !#kqfe>!kwws9,,ttt-,gju=?,gju=?gju#jg>?b#kqfe>! !#`obpp>!!=?jnd#pq`>!kwws9,,`qjsw!#pq`>!kwws9,,\t?p`qjsw#obmdvbdf>!,,FM!#!kwws9,,ttt-tfm`lgfVQJ@lnslmfmw+!#kqfe>!ibubp`qjsw9?gju#`obpp>!`lmwfmwgl`vnfmw-tqjwf+$?p`slpjwjlm9#baplovwf8p`qjsw#pq`>!kwws9,,#pwzof>!nbqdjm.wls9-njm-ip!=?,p`qjsw=\t?,gju=\t?gju#`obpp>!t0-lqd,2:::,{kwno!#\t\x0e\t?,algz=\x0e\t?,kwno=gjpwjm`wjlm#afwtffm,!#wbqdfw>!\\aobmh!=?ojmh#kqfe>!kwws9,,fm`lgjmd>!vwe.;!<=\tt-bggFufmwOjpwfmfq<b`wjlm>!kwws9,,ttt-j`lm!#kqfe>!kwws9,,#pwzof>!ab`hdqlvmg9wzsf>!wf{w,`pp!#,=\tnfwb#sqlsfqwz>!ld9w?jmsvw#wzsf>!wf{w!##pwzof>!wf{w.bojdm9wkf#gfufolsnfmw#le#wzofpkffw!#wzsf>!wfkwno8#`kbqpfw>vwe.;jp#`lmpjgfqfg#wl#afwbaof#tjgwk>!233&!#Jm#bggjwjlm#wl#wkf#`lmwqjavwfg#wl#wkf#gjeefqfm`fp#afwtffmgfufolsnfmw#le#wkf#Jw#jp#jnslqwbmw#wl#?,p`qjsw=\t\t?p`qjsw##pwzof>!elmw.pjyf92=?,psbm=?psbm#jg>daOjaqbqz#le#@lmdqfpp?jnd#pq`>!kwws9,,jnFmdojpk#wqbmpobwjlmB`bgfnz#le#P`jfm`fpgju#pwzof>!gjpsobz9`lmpwqv`wjlm#le#wkf-dfwFofnfmwAzJg+jg*jm#`lmivm`wjlm#tjwkFofnfmw+$p`qjsw$*8#?nfwb#sqlsfqwz>!ld9<}=f<W<_<\\=l=m<V<T\t#wzsf>!wf{w!#mbnf>!=Sqjub`z#Sloj`z?,b=bgnjmjpwfqfg#az#wkffmbaofPjmdofQfrvfpwpwzof>%rvlw8nbqdjm9?,gju=?,gju=?,gju=?=?jnd#pq`>!kwws9,,j#pwzof>%rvlw8eolbw9qfefqqfg#wl#bp#wkf#wlwbo#slsvobwjlm#lejm#Tbpkjmdwlm/#G-@-#pwzof>!ab`hdqlvmg.bnlmd#lwkfq#wkjmdp/lqdbmjybwjlm#le#wkfsbqwj`jsbwfg#jm#wkfwkf#jmwqlgv`wjlm#lejgfmwjejfg#tjwk#wkfej`wjlmbo#`kbqb`wfq#L{elqg#Vmjufqpjwz#njpvmgfqpwbmgjmd#leWkfqf#bqf/#kltfufq/pwzofpkffw!#kqfe>!,@lovnajb#Vmjufqpjwzf{sbmgfg#wl#jm`ovgfvpvbooz#qfefqqfg#wljmgj`bwjmd#wkbw#wkfkbuf#pvddfpwfg#wkbwbeejojbwfg#tjwk#wkf`lqqfobwjlm#afwtffmmvnafq#le#gjeefqfmw=?,wg=?,wq=?,wbaof=Qfsvaoj`#le#Jqfobmg\t?,p`qjsw=\t?p`qjsw#vmgfq#wkf#jmeovfm`f`lmwqjavwjlm#wl#wkfLeej`jbo#tfapjwf#lekfbgrvbqwfqp#le#wkf`fmwfqfg#bqlvmg#wkfjnsoj`bwjlmp#le#wkfkbuf#affm#gfufolsfgEfgfqbo#Qfsvaoj`#leaf`bnf#jm`qfbpjmdoz`lmwjmvbwjlm#le#wkfMlwf/#kltfufq/#wkbwpjnjobq#wl#wkbw#le#`bsbajojwjfp#le#wkfb``lqgbm`f#tjwk#wkfsbqwj`jsbmwp#jm#wkfevqwkfq#gfufolsnfmwvmgfq#wkf#gjqf`wjlmjp#lewfm#`lmpjgfqfgkjp#zlvmdfq#aqlwkfq?,wg=?,wq=?,wbaof=?b#kwws.frvju>![.VB.skzpj`bo#sqlsfqwjfple#Aqjwjpk#@lovnajbkbp#affm#`qjwj`jyfg+tjwk#wkf#f{`fswjlmrvfpwjlmp#balvw#wkfsbppjmd#wkqlvdk#wkf3!#`foosbggjmd>!3!#wklvpbmgp#le#sflsofqfgjqf`wp#kfqf-#Elqkbuf#`kjogqfm#vmgfq&0F&0@,p`qjsw&0F!**8?b#kqfe>!kwws9,,ttt-?oj=?b#kqfe>!kwws9,,pjwf\\mbnf!#`lmwfmw>!wf{w.gf`lqbwjlm9mlmfpwzof>!gjpsobz9#mlmf?nfwb#kwws.frvju>![.mft#Gbwf+*-dfwWjnf+*#wzsf>!jnbdf,{.j`lm!?,psbm=?psbm#`obpp>!obmdvbdf>!ibubp`qjswtjmglt-ol`bwjlm-kqfe?b#kqfe>!ibubp`qjsw9..=\x0e\t?p`qjsw#wzsf>!w?b#kqfe>$kwws9,,ttt-klqw`vw#j`lm!#kqfe>!?,gju=\x0e\t?gju#`obpp>!?p`qjsw#pq`>!kwws9,,!#qfo>!pwzofpkffw!#w?,gju=\t?p`qjsw#wzsf>,b=#?b#kqfe>!kwws9,,#booltWqbmpsbqfm`z>![.VB.@lnsbwjaof!#`lmqfobwjlmpkjs#afwtffm\t?,p`qjsw=\x0e\t?p`qjsw#?,b=?,oj=?,vo=?,gju=bppl`jbwfg#tjwk#wkf#sqldqbnnjmd#obmdvbdf?,b=?b#kqfe>!kwws9,,?,b=?,oj=?oj#`obpp>!elqn#b`wjlm>!kwws9,,?gju#pwzof>!gjpsobz9wzsf>!wf{w!#mbnf>!r!?wbaof#tjgwk>!233&!#ab`hdqlvmg.slpjwjlm9!#alqgfq>!3!#tjgwk>!qfo>!pklqw`vw#j`lm!#k5=?vo=?oj=?b#kqfe>!##?nfwb#kwws.frvju>!`pp!#nfgjb>!p`qffm!#qfpslmpjaof#elq#wkf#!#wzsf>!bssoj`bwjlm,!#pwzof>!ab`hdqlvmg.kwno8#`kbqpfw>vwe.;!#booltwqbmpsbqfm`z>!pwzofpkffw!#wzsf>!wf\x0e\t?nfwb#kwws.frvju>!=?,psbm=?psbm#`obpp>!3!#`foopsb`jmd>!3!=8\t?,p`qjsw=\t?p`qjsw#plnfwjnfp#`boofg#wkfglfp#mlw#mf`fppbqjozElq#nlqf#jmelqnbwjlmbw#wkf#afdjmmjmd#le#?"GL@WZSF#kwno=?kwnosbqwj`vobqoz#jm#wkf#wzsf>!kjggfm!#mbnf>!ibubp`qjsw9uljg+3*8!feef`wjufmfpp#le#wkf#bvwl`lnsofwf>!lee!#dfmfqbooz#`lmpjgfqfg=?jmsvw#wzsf>!wf{w!#!=?,p`qjsw=\x0e\t?p`qjswwkqlvdklvw#wkf#tlqog`lnnlm#njp`lm`fswjlmbppl`jbwjlm#tjwk#wkf?,gju=\t?,gju=\t?gju#`gvqjmd#kjp#ojefwjnf/`lqqfpslmgjmd#wl#wkfwzsf>!jnbdf,{.j`lm!#bm#jm`qfbpjmd#mvnafqgjsolnbwj`#qfobwjlmpbqf#lewfm#`lmpjgfqfgnfwb#`kbqpfw>!vwe.;!#?jmsvw#wzsf>!wf{w!#f{bnsofp#jm`ovgf#wkf!=?jnd#pq`>!kwws9,,jsbqwj`jsbwjlm#jm#wkfwkf#fpwbaojpknfmw#le\t?,gju=\t?gju#`obpp>!%bns8maps8%bns8maps8wl#gfwfqnjmf#tkfwkfqrvjwf#gjeefqfmw#eqlnnbqhfg#wkf#afdjmmjmdgjpwbm`f#afwtffm#wkf`lmwqjavwjlmp#wl#wkf`lmeoj`w#afwtffm#wkftjgfoz#`lmpjgfqfg#wltbp#lmf#le#wkf#ejqpwtjwk#ubqzjmd#gfdqffpkbuf#psf`vobwfg#wkbw+gl`vnfmw-dfwFofnfmwsbqwj`jsbwjmd#jm#wkflqjdjmbooz#gfufolsfgfwb#`kbqpfw>!vwe.;!=#wzsf>!wf{w,`pp!#,=\tjmwfq`kbmdfbaoz#tjwknlqf#`olpfoz#qfobwfgpl`jbo#bmg#slojwj`bowkbw#tlvog#lwkfqtjpfsfqsfmgj`vobq#wl#wkfpwzof#wzsf>!wf{w,`ppwzsf>!pvanjw!#mbnf>!ebnjojfp#qfpjgjmd#jmgfufolsjmd#`lvmwqjfp`lnsvwfq#sqldqbnnjmdf`lmlnj`#gfufolsnfmwgfwfqnjmbwjlm#le#wkfelq#nlqf#jmelqnbwjlmlm#pfufqbo#l``bpjlmpslqwvdv/Fp#+Fvqlsfv*<O<V=l<\\={<Q=m=`<V<\\=o<V=l<\\={<Q=m=`<V<\\<L<R=m=m<T<U=m<V<R<U<P<\\=n<Y=l<T<\\<W<R<^<T<Q=h<R=l<P<\\=j<T<T=o<S=l<\\<^<W<Y<Q<T=c<Q<Y<R<]=i<R<X<T<P<R<T<Q=h<R=l<P<\\=j<T=c<t<Q=h<R=l<P<\\=j<T=c<L<Y=m<S=o<]<W<T<V<T<V<R<W<T=k<Y=m=n<^<R<T<Q=h<R=l<P<\\=j<T=b=n<Y=l=l<T=n<R=l<T<T<X<R=m=n<\\=n<R=k<Q<R4K5h5i4F5d4K4@4C5d5j4K5h4K4X4F4]4K5o4K4F4K5h4K5n4F4]4K4A4K4Fkwno8#`kbqpfw>VWE.;!#pfwWjnflvw+evm`wjlm+*gjpsobz9jmojmf.aol`h8?jmsvw#wzsf>!pvanjw!#wzsf#>#$wf{w,ibubp`qj?jnd#pq`>!kwws9,,ttt-!#!kwws9,,ttt-t0-lqd,pklqw`vw#j`lm!#kqfe>!!#bvwl`lnsofwf>!lee!#?,b=?,gju=?gju#`obpp>?,b=?,oj=\t?oj#`obpp>!`pp!#wzsf>!wf{w,`pp!#?elqn#b`wjlm>!kwws9,,{w,`pp!#kqfe>!kwws9,,ojmh#qfo>!bowfqmbwf!#\x0e\t?p`qjsw#wzsf>!wf{w,#lm`oj`h>!ibubp`qjsw9+mft#Gbwf*-dfwWjnf+*~kfjdkw>!2!#tjgwk>!2!#Sflsof$p#Qfsvaoj`#le##?b#kqfe>!kwws9,,ttt-wf{w.gf`lqbwjlm9vmgfqwkf#afdjmmjmd#le#wkf#?,gju=\t?,gju=\t?,gju=\tfpwbaojpknfmw#le#wkf#?,gju=?,gju=?,gju=?,g ujftslqwxnjm.kfjdkw9\t?p`qjsw#pq`>!kwws9,,lswjlm=?lswjlm#ubovf>lewfm#qfefqqfg#wl#bp#,lswjlm=\t?lswjlm#ubov?"GL@WZSF#kwno=\t?"..XJmwfqmbwjlmbo#Bjqslqw=\t?b#kqfe>!kwws9,,ttt?,b=?b#kqfe>!kwws9,,t\fTL\fT^\fTE\fT^\fUh\fT{\fTN\roI\ro|\roL\ro{\roO\rov\rot\nAO\x05Gx\bTA\nzk#+\vUm\x05Gx*\fHD\fHS\fH\\\fIa\fHJ\fIk\fHZ\fHM\fHR\fHe\fHD\fH^\fIg\fHM\fHy\fIa\fH[\fIk\fHH\fIa\fH\\\fHp\fHR\fHD\fHy\fHR\fH\\\fIl\fHT\fHn\fH@\fHn\fHK\fHS\fHH\fHT\fIa\fHI\fHR\fHF\fHD\fHR\fHT\fIa\fHY\fIl\fHy\fHR\fH\\\fHT\fHn\fHT\fIa\fHy\fH\\\fHO\fHT\fHR\fHB\fH{\fIa\fH\\\fIl\fHv\fHS\fHs\fIa\fHL\fIg\fHn\fHY\fHS\fHp\fIa\fHr\fHR\fHD\fHi\fHB\fIk\fH\\\fHS\fHy\fHR\fHY\fHS\fHA\fHS\fHD\fIa\fHD\fH{\fHR\fHM\fHS\fHC\fHR\fHm\fHy\fIa\fHC\fIg\fHn\fHy\fHS\fHT\fIm\fH\\\fHy\fIa\fH[\fHR\fHF\fHU\fIm\fHm\fHv\fHH\fIl\fHF\fIa\fH\\\fH@\fHn\fHK\fHD\fHs\fHS\fHF\fIa\fHF\fHO\fIl\fHy\fIa\fH\\\fHS\fHy\fIk\fHs\fHF\fIa\fH\\\fHR\fH\\\fHn\fHA\fHF\fIa\fH\\\fHR\fHF\fIa\fHH\fHB\fHR\fH^\fHS\fHy\fIg\fHn\fH\\\fHG\fHP\fIa\fHH\fHR\fH\\\fHD\fHS\fH\\\fIa\fHB\fHR\fHO\fH^\fHS\fHB\fHS\fHs\fIk\fHMgfp`qjswjlm!#`lmwfmw>!gl`vnfmw-ol`bwjlm-sqlw-dfwFofnfmwpAzWbdMbnf+?"GL@WZSF#kwno=\t?kwno#?nfwb#`kbqpfw>!vwe.;!=9vqo!#`lmwfmw>!kwws9,,-`pp!#qfo>!pwzofpkffw!pwzof#wzsf>!wf{w,`pp!=wzsf>!wf{w,`pp!#kqfe>!t0-lqd,2:::,{kwno!#{nowzsf>!wf{w,ibubp`qjsw!#nfwklg>!dfw!#b`wjlm>!ojmh#qfo>!pwzofpkffw!##>#gl`vnfmw-dfwFofnfmwwzsf>!jnbdf,{.j`lm!#,=`foosbggjmd>!3!#`foops-`pp!#wzsf>!wf{w,`pp!#?,b=?,oj=?oj=?b#kqfe>!!#tjgwk>!2!#kfjdkw>!2!!=?b#kqfe>!kwws9,,ttt-pwzof>!gjpsobz9mlmf8!=bowfqmbwf!#wzsf>!bssoj.,,T0@,,GWG#[KWNO#2-3#foopsb`jmd>!3!#`foosbg#wzsf>!kjggfm!#ubovf>!,b=%maps8?psbm#qlof>!p\t?jmsvw#wzsf>!kjggfm!#obmdvbdf>!IbubP`qjsw!##gl`vnfmw-dfwFofnfmwpAd>!3!#`foopsb`jmd>!3!#zsf>!wf{w,`pp!#nfgjb>!wzsf>$wf{w,ibubp`qjsw$tjwk#wkf#f{`fswjlm#le#zsf>!wf{w,`pp!#qfo>!pw#kfjdkw>!2!#tjgwk>!2!#>$(fm`lgfVQJ@lnslmfmw+?ojmh#qfo>!bowfqmbwf!#\talgz/#wq/#jmsvw/#wf{wnfwb#mbnf>!qlalwp!#`lmnfwklg>!slpw!#b`wjlm>!=\t?b#kqfe>!kwws9,,ttt-`pp!#qfo>!pwzofpkffw!#?,gju=?,gju=?gju#`obppobmdvbdf>!ibubp`qjsw!=bqjb.kjggfm>!wqvf!=.[?qjsw!#wzsf>!wf{w,ibubpo>38~*+*8\t+evm`wjlm+*xab`hdqlvmg.jnbdf9#vqo+,b=?,oj=?oj=?b#kqfe>!k\n\n?oj=?b#kqfe>!kwws9,,bwlq!#bqjb.kjggfm>!wqv=#?b#kqfe>!kwws9,,ttt-obmdvbdf>!ibubp`qjsw!#,lswjlm=\t?lswjlm#ubovf,gju=?,gju=?gju#`obpp>qbwlq!#bqjb.kjggfm>!wqf>+mft#Gbwf*-dfwWjnf+*slqwvdv/Fp#+gl#Aqbpjo*<R=l<_<\\<Q<T<[<\\=j<T<T<^<R<[<P<R<Z<Q<R=m=n=`<R<]=l<\\<[<R<^<\\<Q<T=c=l<Y<_<T=m=n=l<\\=j<T<T<^<R<[<P<R<Z<Q<R=m=n<T<R<]=c<[<\\=n<Y<W=`<Q<\\?"GL@WZSF#kwno#SVAOJ@#!mw.Wzsf!#`lmwfmw>!wf{w,?nfwb#kwws.frvju>!@lmwfqbmpjwjlmbo,,FM!#!kwws9?kwno#{nomp>!kwws9,,ttt.,,T0@,,GWG#[KWNO#2-3#WGWG,{kwno2.wqbmpjwjlmbo,,ttt-t0-lqd,WQ,{kwno2,sf#>#$wf{w,ibubp`qjsw$8?nfwb#mbnf>!gfp`qjswjlmsbqfmwMlgf-jmpfqwAfelqf?jmsvw#wzsf>!kjggfm!#mbip!#wzsf>!wf{w,ibubp`qj+gl`vnfmw*-qfbgz+evm`wjp`qjsw#wzsf>!wf{w,ibubpjnbdf!#`lmwfmw>!kwws9,,VB.@lnsbwjaof!#`lmwfmw>wno8#`kbqpfw>vwe.;!#,=\tojmh#qfo>!pklqw`vw#j`lm?ojmh#qfo>!pwzofpkffw!#?,p`qjsw=\t?p`qjsw#wzsf>>#gl`vnfmw-`qfbwfFofnfm?b#wbqdfw>!\\aobmh!#kqfe>#gl`vnfmw-dfwFofnfmwpAjmsvw#wzsf>!wf{w!#mbnf>b-wzsf#>#$wf{w,ibubp`qjmsvw#wzsf>!kjggfm!#mbnfkwno8#`kbqpfw>vwe.;!#,=gwg!=\t?kwno#{nomp>!kwws.,,T0@,,GWG#KWNO#7-32#WfmwpAzWbdMbnf+$p`qjsw$*jmsvw#wzsf>!kjggfm!#mbn?p`qjsw#wzsf>!wf{w,ibubp!#pwzof>!gjpsobz9mlmf8!=gl`vnfmw-dfwFofnfmwAzJg+>gl`vnfmw-`qfbwfFofnfmw+$#wzsf>$wf{w,ibubp`qjsw$jmsvw#wzsf>!wf{w!#mbnf>!g-dfwFofnfmwpAzWbdMbnf+pmj`bo!#kqfe>!kwws9,,ttt-@,,GWG#KWNO#7-32#Wqbmpjw?pwzof#wzsf>!wf{w,`pp!=\t\t?pwzof#wzsf>!wf{w,`pp!=jlmbo-gwg!=\t?kwno#{nomp>kwws.frvju>!@lmwfmw.Wzsfgjmd>!3!#`foopsb`jmd>!3!kwno8#`kbqpfw>vwe.;!#,=\t#pwzof>!gjpsobz9mlmf8!=??oj=?b#kqfe>!kwws9,,ttt-#wzsf>$wf{w,ibubp`qjsw$=<X<Y=c=n<Y<W=`<Q<R=m=n<T=m<R<R=n<^<Y=n=m=n<^<T<T<S=l<R<T<[<^<R<X=m=n<^<\\<]<Y<[<R<S<\\=m<Q<R=m=n<T\fHF\fIm\fHT\fIa\fHH\fHS\fHy\fHR\fHy\fHR\fHn\fH{\fIa\fH\\\fIk\fHT\fHe\fHD\fIa\fHU\fIg\fHn\fHD\fIk\fHY\fHS\fHK\fHR\fHD\fHT\fHA\fHR\fHG\fHS\fHy\fIa\fHT\fHS\fHn\fH{\fHT\fIm\fH\\\fHy\fIa\fH[\fHS\fHH\fHy\fIe\fHF\fIl\fH\\\fHR\fHk\fHs\fHY\fHS\fHp\fIa\fHr\fHR\fHF\fHD\fHy\fHR\fH\\\fIa\fH\\\fHY\fHR\fHd\fHT\fHy\fIa\fH\\\fHS\fHC\fHH\fHR',"\u06f7%\u018c'T%\x85'W%\xd7%O%g%\xa6&\u0193%\u01e5&>&*&'&^&\x88\u0178\u0c3e&\u01ad&\u0192&)&^&%&'&\x82&P&1&\xb1&3&]&m&u&E&t&C&\xcf&V&V&/&>&6&\u0f76\u177co&p&@&E&M&P&x&@&F&e&\xcc&7&:&(&D&0&C&)&.&F&-&1&(&L&F&1\u025e*\u03ea\u21f3&\u1372&K&;&)&E&H&P&0&?&9&V&\x81&-&v&a&,&E&)&?&=&'&'&B&\u0d2e&\u0503&\u0316*&*8&%&%&&&%,)&\x9a&>&\x86&7&]&F&2&>&J&6&n&2&%&?&\x8e&2&6&J&g&-&0&,&*&J&*&O&)&6&(&<&B&N&.&P&@&2&.&W&M&%\u053c\x84(,(<&,&\u03da&\u18c7&-&,(%&(&%&(\u013b0&X&D&\x81&j&'&J&(&.&B&3&Z&R&h&3&E&E&<\xc6-\u0360\u1ef3&%8?&@&,&Z&@&0&J&,&^&x&_&6&C&6&C\u072c\u2a25&f&-&-&-&-&,&J&2&8&z&8&C&Y&8&-&d&\u1e78\xcc-&7&1&F&7&t&W&7&I&.&.&^&=\u0f9c\u19d3&8(>&/&/&\u077b')'\u1065')'%@/&0&%\u043e\u09c0*&*@&C\u053d\u05d4\u0274\u05eb4\u0dd7\u071a\u04d16\u0d84&/\u0178\u0303Z&*%\u0246\u03ff&\u0134&1\xa8\u04b4\u0174",w,"AAAAKKLLKKKKKJJIHHIHHGGFF"),function(f,w){if(w.length>31)throw new Error("sizeBits length must be at most "+wf(31));for(let f=0;f<4;++f)if(0!==w[f])throw new Error("first "+wf(4)+" must be 0");const b=N,j=$;j.set(w.subarray(0,w.length),0);let l=0;const m=f.length;for(let f=0;f<w.length;++f){b[f]=l;const w=j[f];if(0!==w){if(w>=31)throw new Error("newSizeBits values must be less than 31");if(l+=f<<w,l<=0||l>m)throw new Error("newSizeBits is inconsistent: overflow")}}for(let f=w.length;f<32;++f)b[f]=l;if(l!==m)throw new Error("newSizeBits is inconsistent: underflow");L=f}(f,w)}function ff(f){this.data=new Int8Array(0),this.offset=0,this.data=f}function wf(f){return f.toString()}function bf(f,w,b,j){if(null===f)return-1;let l=Math.min(f.offset+j,f.data.length),m=l-f.offset;return w.set(f.data.subarray(f.offset,l),b),f.offset+=m,m}return function(f,w){let b=new Z;if(v(b,new ff(f)),w){let f=w.customDictionary;f&&function(f,w){if(1!==f.j)throw new Error("State MUST be freshly initialized");if(0===f.Vf&&(f.Tf=new Array(16),f.df=new Int32Array(16),f.tf=-1),15===f.Vf)throw new Error("Too many dictionary chunks");f.Tf[f.Vf]=w,f.Vf++,f.vf+=w.length,f.df[f.Vf]=f.vf}(b,f)}let j=0,l=[];for(;;){let f=new Int8Array(16384);if(l.push(f),b.nf=f,b.gf=0,b.lf=16384,b.mf=0,V(b),j+=b.mf,b.mf<16384)break}!function(f){if(0===f.j)throw new Error("State MUST be initialized");11!==f.j&&(f.j=11,null!==f.input&&(f.input=null))}(b);let m=new Int8Array(j),p=0;for(let f=0;f<l.length;++f){let w=l[f],b=Math.min(j,p+16384)-p;b<16384?m.set(w.subarray(0,b),p):m.set(w,p),p+=b}return m}})();
  }
})();
