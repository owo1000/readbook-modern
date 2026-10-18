# ReadBook 1.5 菜单与命令 ID（真值）

## `PlayMidi` 菜单资源 101

| 命令ID | 文本 | 状态 |
|---|---|---|
| 40002 | 打开Midi文件(&O) | `0x0` |
| 40001 | 播放(&P) | `0x0` |
| 40003 | 暂停(&T) | `0x0` |
| 40004 | 停止(&S) | `0x0` |

## `ReadBook` 菜单资源 128

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | 文件(&F) | `0x1610` |
| 32820 | &nbsp;&nbsp;文件列表(&L)...	Ctrl+O | `0x0` |
| 32821 | &nbsp;&nbsp;打开文件(&O)... | `0x0` |
| 32902 | &nbsp;&nbsp;打开剪贴板(&J)	Ctrl+V | `0x0` |
| 57602 | &nbsp;&nbsp;关闭(&C)	Ctrl+X | `0x0` |
| 32900 | &nbsp;&nbsp;存盘(&S)	Ctrl+S | `0x0` |
| 57604 | &nbsp;&nbsp;另存为(&A)... | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32935 | &nbsp;&nbsp;合并文件(&U) | `0x0` |
| 32932 | &nbsp;&nbsp;打开多个文件(&M)... | `0x0` |
| 32936 | &nbsp;&nbsp;增加打开文件(&F) | `0x0` |
| 32933 | &nbsp;&nbsp;调整文件次序(&R) | `0x0` |
| 32934 | &nbsp;&nbsp;合并存盘(&A) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32783 | &nbsp;&nbsp;文件信息(&I)	Ctrl+I | `0x0` |
| 32832 | &nbsp;&nbsp;删除当前文件(&D) | `0x0` |
| 32912 | &nbsp;&nbsp;当前文件改名(&R) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32906 | &nbsp;&nbsp;ID_FILE_PRINT_NULL | `0x0` |
|  | &nbsp;&nbsp;按序号次序打开 | `0x210` |
| 32845 | &nbsp;&nbsp;&nbsp;&nbsp;上一个文件(&F)	Ctrl+[ | `0x0` |
| 32846 | &nbsp;&nbsp;&nbsp;&nbsp;下一个文件(&N)	Ctrl+] | `0x0` |
|  | &nbsp;&nbsp;曾经打开的文件 | `0x210` |
| 0 | &nbsp;&nbsp;&nbsp;&nbsp;(分隔线) | `0x803` |
| 32791 | &nbsp;&nbsp;&nbsp;&nbsp;更多的(&M)...	Ctrl+R | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 57665 | &nbsp;&nbsp;退出(&X)	Alt+X | `0x0` |
|  | 编辑(&E) | `0xd10` |
| 57634 | &nbsp;&nbsp;复制(&C)	Ctrl+C | `0x0` |
| 32853 | &nbsp;&nbsp;局部编辑(&E) | `0x0` |
| 32939 | &nbsp;&nbsp;外部编辑器(&O)	Ctrl+E | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32854 | &nbsp;&nbsp;全选(&A)	Ctrl+A | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 57636 | &nbsp;&nbsp;查找(&F)	Ctrl+F | `0x0` |
| 32790 | &nbsp;&nbsp;查找下一个(&C)	F3 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 1008 | &nbsp;&nbsp;增加书签(&Q)	Ctrl+Q | `0x0` |
| 32899 | &nbsp;&nbsp;书签(&S)	Alt+F2 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32791 | &nbsp;&nbsp;历史文件管理(&M)	CTRL+R | `0x0` |
|  | 视图(&V) | `0x1110` |
| 32785 | &nbsp;&nbsp;题目(&M)	Ctrl+W | `0x0` |
| 59392 | &nbsp;&nbsp;工具(&T)	Ctrl+T | `0x0` |
| 32786 | &nbsp;&nbsp;控制(&K)	Ctrl+K | `0x0` |
| 32838 | &nbsp;&nbsp;文件(&F)	` | `0x0` |
| 1024 | &nbsp;&nbsp;水线(&L)	Ctrl+L | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32834 | &nbsp;&nbsp;全屏显示(&F)	Tab | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32773 | &nbsp;&nbsp;卷动(&P)	Enter | `0x0` |
| 32809 | &nbsp;&nbsp;鼠标控制(&M)	Ctrl+M | `0x0` |
| 32945 | &nbsp;&nbsp;使用IE浏览器 | `0x1` |
|  | &nbsp;&nbsp;速度 | `0x210` |
| 32803 | &nbsp;&nbsp;&nbsp;&nbsp;加速(&A)	+ | `0x0` |
| 32804 | &nbsp;&nbsp;&nbsp;&nbsp;减速(&S)	- | `0x0` |
|  | &nbsp;&nbsp;转换 | `0x310` |
| 32806 | &nbsp;&nbsp;&nbsp;&nbsp;智能分段(&F)	Ctrl + Enter | `0x0` |
| 32807 | &nbsp;&nbsp;&nbsp;&nbsp;BIG5(&B)	Ctrl+B | `0x0` |
| 32808 | &nbsp;&nbsp;&nbsp;&nbsp;HTML(&H)	Ctrl+H | `0x0` |
|  | &nbsp;&nbsp;字体大小 | `0x510` |
| 32815 | &nbsp;&nbsp;&nbsp;&nbsp;最大(&G)		Alt+1 | `0x0` |
| 32816 | &nbsp;&nbsp;&nbsp;&nbsp;较大(&L)		Alt+2 | `0x0` |
| 32817 | &nbsp;&nbsp;&nbsp;&nbsp;中(&M)		Alt+3 | `0x0` |
| 32818 | &nbsp;&nbsp;&nbsp;&nbsp;较小(&S)		Alt+4 | `0x0` |
| 32819 | &nbsp;&nbsp;&nbsp;&nbsp;最小(&A)		Alt+5 | `0x0` |
|  | &nbsp;&nbsp;显示 | `0x410` |
| 32919 | &nbsp;&nbsp;&nbsp;&nbsp;简体显示 | `0x0` |
| 32920 | &nbsp;&nbsp;&nbsp;&nbsp;繁体显示 | `0x0` |
| 0 | &nbsp;&nbsp;&nbsp;&nbsp;(分隔线) | `0x803` |
| 32922 | &nbsp;&nbsp;&nbsp;&nbsp;原码显示 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32771 | &nbsp;&nbsp;配置(&O)	Alt+S | `0x0` |
|  | 收藏(&A) | `0x310` |
| 32855 | &nbsp;&nbsp;添加到收藏书架(&A)	Ctrl+D | `0x0` |
| 32857 | &nbsp;&nbsp;整理书架(&O)... | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
|  | 帮助(&H) | `0x910` |
| 57670 | &nbsp;&nbsp;帮助(&H)	F1 | `0x0` |
| 32849 | &nbsp;&nbsp;如何注册(&?) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32929 | &nbsp;&nbsp;写信给作者(&E) | `0x0` |
| 32928 | &nbsp;&nbsp;到 &ReadBOOK 的主页 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32943 | &nbsp;&nbsp;网上付费注册(&O) | `0x0` |
| 32848 | &nbsp;&nbsp;填写注册码(&R) | `0x0` |
| 57664 | &nbsp;&nbsp;关于(&A)ReadBook... | `0x0` |

## `ReadBook` 菜单资源 132

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | NULL | `0x1c10` |
| 1004 | &nbsp;&nbsp;play | `0x0` |
| 57603 | &nbsp;&nbsp;play | `0x0` |
| 32774 | &nbsp;&nbsp;DOWN | `0x0` |
| 32775 | &nbsp;&nbsp;UP | `0x0` |
| 32776 | &nbsp;&nbsp;pgdn | `0x0` |
| 32777 | &nbsp;&nbsp;pgup | `0x0` |
| 32778 | &nbsp;&nbsp;home | `0x0` |
| 32779 | &nbsp;&nbsp;end | `0x0` |
| 32780 | &nbsp;&nbsp;goto Here | `0x0` |
| 1008 | &nbsp;&nbsp;Addbook | `0x0` |
| 32784 | &nbsp;&nbsp;autoopen | `0x0` |
| 1028 | &nbsp;&nbsp;delenter | `0x0` |
| 1045 | &nbsp;&nbsp;html | `0x0` |
| 1029 | &nbsp;&nbsp;big5 | `0x0` |
| 1031 | &nbsp;&nbsp;MouseCon | `0x0` |
| 32788 | &nbsp;&nbsp;到达(&G)	Ctrl+G | `0x0` |
| 32811 | &nbsp;&nbsp;zoom out | `0x0` |
| 32812 | &nbsp;&nbsp;z in | `0x0` |
| 32258 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32822 | &nbsp;&nbsp;ID_FILE_RECENT | `0x0` |
| 32850 | &nbsp;&nbsp;ID_VERIFY_RELEASE | `0x0` |
| 32851 | &nbsp;&nbsp;ID_VERIFY_RELEASE_ERROR | `0x0` |
| 42000 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32909 | &nbsp;&nbsp;ID_PLAY | `0x0` |
| 32910 | &nbsp;&nbsp;ID_STOP | `0x0` |
| 32917 | &nbsp;&nbsp;ID_FILE_RENAME_MESSAGE | `0x0` |
| 32918 | &nbsp;&nbsp;ID_FILE_CLOSE_CLEAR | `0x0` |
| 32923 | &nbsp;&nbsp;ID_SHOW_MIN | `0x0` |
|  | NULL2 | `0x1410` |
| 32792 | &nbsp;&nbsp;  | `0x0` |
| 32793 | &nbsp;&nbsp;  | `0x0` |
| 32794 | &nbsp;&nbsp;  | `0x0` |
| 32795 | &nbsp;&nbsp;  | `0x0` |
| 32796 | &nbsp;&nbsp;  | `0x0` |
| 32797 | &nbsp;&nbsp;  | `0x0` |
| 32798 | &nbsp;&nbsp;  | `0x0` |
| 32799 | &nbsp;&nbsp;  | `0x0` |
| 32800 | &nbsp;&nbsp;  | `0x0` |
| 32801 | &nbsp;&nbsp;  | `0x0` |
| 1069 | &nbsp;&nbsp;IDC_FONT_SIZE | `0x0` |
| 32833 | &nbsp;&nbsp;NextPage | `0x0` |
| 32835 | &nbsp;&nbsp;highSpeed | `0x0` |
| 32839 | &nbsp;&nbsp;ID_FILE_BAR_RESET | `0x0` |
| 32840 | &nbsp;&nbsp;fbn | `0x0` |
| 32842 | &nbsp;&nbsp;fbd | `0x0` |
| 32841 | &nbsp;&nbsp;fbu | `0x0` |
| 32843 | &nbsp;&nbsp;fb P | `0x0` |
| 32844 | &nbsp;&nbsp;Fb_enter | `0x0` |
| 32940 | &nbsp;&nbsp;SWAP_HORIZONTAL | `0x0` |
|  | speed | `0x910` |
| 32823 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32824 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32825 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32826 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32827 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32828 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32829 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32830 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32831 | &nbsp;&nbsp;(分隔线) | `0x803` |
|  | a | `0x2810` |
| 32858 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32859 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32860 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32861 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32862 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32863 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32864 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32865 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32866 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32867 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32868 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32869 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32870 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32871 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32872 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32873 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32874 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32875 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32876 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32877 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32878 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32879 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32880 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32881 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32882 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32883 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32884 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32885 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32886 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32887 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32888 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32889 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32890 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32891 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32892 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32893 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32894 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32895 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32896 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32897 | &nbsp;&nbsp;(分隔线) | `0x803` |
|  | aaa | `0x210` |
| 32847 | &nbsp;&nbsp;索易共享软件联盟(&S) | `0x0` |
| 32847 | &nbsp;&nbsp;About   &Soim | `0x0` |

## `ReadBook` 菜单资源 167

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | Pop | `0x510` |
| 32815 | &nbsp;&nbsp;最大(&G)		Alt+1 | `0x0` |
| 32816 | &nbsp;&nbsp;较大(&L)		Alt+2 | `0x0` |
| 32817 | &nbsp;&nbsp;中(&M)		Alt+3 | `0x0` |
| 32818 | &nbsp;&nbsp;较小(&S)		Alt+4 | `0x0` |
| 32819 | &nbsp;&nbsp;最小(&A)		Alt+5 | `0x0` |

## `ReadBook` 菜单资源 168

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | &File | `0x1610` |
| 32820 | &nbsp;&nbsp;&List file...	Ctrl+O | `0x0` |
| 32821 | &nbsp;&nbsp;&Open file | `0x0` |
| 32902 | &nbsp;&nbsp;Ope&n Clipboard	Ctrl+V | `0x0` |
| 57602 | &nbsp;&nbsp;&Close	Ctrl+X | `0x0` |
| 32900 | &nbsp;&nbsp;Save	Ctrl+S | `0x0` |
| 57604 | &nbsp;&nbsp;Save &As... | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32935 | &nbsp;&nbsp;&Unite File | `0x0` |
| 32932 | &nbsp;&nbsp;Open &MultFile... | `0x0` |
| 32936 | &nbsp;&nbsp;Add &File | `0x0` |
| 32933 | &nbsp;&nbsp;File&Rank | `0x0` |
| 32934 | &nbsp;&nbsp;MultFile S&ave | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32783 | &nbsp;&nbsp;&Info	Ctrl+I | `0x0` |
| 32832 | &nbsp;&nbsp;&Delete this file | `0x0` |
| 32912 | &nbsp;&nbsp;&Rename | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32906 | &nbsp;&nbsp;ID_FILE_PRINT_NULL | `0x0` |
|  | &nbsp;&nbsp;&File | `0x210` |
| 32845 | &nbsp;&nbsp;&nbsp;&nbsp;&Before	Ctrl+[ | `0x0` |
| 32846 | &nbsp;&nbsp;&nbsp;&nbsp;&Next	Ctrl+] | `0x0` |
|  | &nbsp;&nbsp;Recent | `0x210` |
| 0 | &nbsp;&nbsp;&nbsp;&nbsp;(分隔线) | `0x803` |
| 32791 | &nbsp;&nbsp;&nbsp;&nbsp;&More...	Ctrl+R | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 57665 | &nbsp;&nbsp;E&xit	Alt+X | `0x0` |
|  | &Edit | `0xd10` |
| 57634 | &nbsp;&nbsp;&Copy	Ctrl+C | `0x0` |
| 32853 | &nbsp;&nbsp;&Edit | `0x0` |
| 32939 | &nbsp;&nbsp;&OtherEdit	Ctrl+E | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32854 | &nbsp;&nbsp;Select A&ll	Ctrl+A | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 57636 | &nbsp;&nbsp;&Find	Ctrl+F | `0x0` |
| 32790 | &nbsp;&nbsp;&Continue find	F3 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 1008 | &nbsp;&nbsp;&Add bookmark	Ctrl+Q | `0x0` |
| 32899 | &nbsp;&nbsp;&Bookmark	Alt+F2 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32791 | &nbsp;&nbsp;Old file explorer	CTRL+R | `0x0` |
|  | &View | `0x1110` |
| 32785 | &nbsp;&nbsp;Titl&e	Ctrl+W | `0x0` |
| 59392 | &nbsp;&nbsp;&Tools bar	Ctrl+T | `0x0` |
| 32786 | &nbsp;&nbsp;&Cortrol bar	Ctrl+K | `0x0` |
| 32838 | &nbsp;&nbsp;&File bar	` | `0x0` |
| 1024 | &nbsp;&nbsp;Ru&le	Ctrl+L | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32834 | &nbsp;&nbsp;&Full screen	Tab | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32773 | &nbsp;&nbsp;&Run	Enter | `0x0` |
| 32809 | &nbsp;&nbsp;MouseCortrol	Ctrl+M | `0x0` |
| 32945 | &nbsp;&nbsp;USE IE | `0x1` |
|  | &nbsp;&nbsp;Speed | `0x210` |
| 32803 | &nbsp;&nbsp;&nbsp;&nbsp;&Add speed	+ | `0x0` |
| 32804 | &nbsp;&nbsp;&nbsp;&nbsp;&Sub speed	- | `0x0` |
|  | &nbsp;&nbsp;Conversion | `0x310` |
| 32806 | &nbsp;&nbsp;&nbsp;&nbsp;&Dispart paragraph	Ctrl + Enter | `0x0` |
| 32807 | &nbsp;&nbsp;&nbsp;&nbsp;BIG5(&B)	Ctrl+B | `0x0` |
| 32808 | &nbsp;&nbsp;&nbsp;&nbsp;HTML(&H)	Ctrl+H | `0x0` |
|  | &nbsp;&nbsp;&Font size | `0x510` |
| 32815 | &nbsp;&nbsp;&nbsp;&nbsp;Lar&gest		Alt+1 | `0x0` |
| 32816 | &nbsp;&nbsp;&nbsp;&nbsp;&Larger		Alt+2 | `0x0` |
| 32817 | &nbsp;&nbsp;&nbsp;&nbsp;&Medium		Alt+3 | `0x0` |
| 32818 | &nbsp;&nbsp;&nbsp;&nbsp;&Smaller		Alt+4 | `0x0` |
| 32819 | &nbsp;&nbsp;&nbsp;&nbsp;Sm&allest		Alt+5 | `0x0` |
|  | &nbsp;&nbsp;Display | `0x410` |
| 32919 | &nbsp;&nbsp;&nbsp;&nbsp;Simplify | `0x0` |
| 32920 | &nbsp;&nbsp;&nbsp;&nbsp;Traditional | `0x0` |
| 0 | &nbsp;&nbsp;&nbsp;&nbsp;(分隔线) | `0x803` |
| 32922 | &nbsp;&nbsp;&nbsp;&nbsp;Normal | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32771 | &nbsp;&nbsp;&Options	Alt+S | `0x0` |
|  | F&avorites | `0x310` |
| 32855 | &nbsp;&nbsp;A&dd to Favorites | `0x0` |
| 32857 | &nbsp;&nbsp;Favorites &Explorer | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
|  | &Help | `0x910` |
| 57670 | &nbsp;&nbsp;&Help	F1 | `0x0` |
| 32849 | &nbsp;&nbsp;R&egister help | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32929 | &nbsp;&nbsp;Email To Magician | `0x0` |
| 32928 | &nbsp;&nbsp;Homepage For ReadBOOK | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32943 | &nbsp;&nbsp;Online register(&O) | `0x0` |
| 32848 | &nbsp;&nbsp;&Register Code | `0x0` |
| 57664 | &nbsp;&nbsp;&About   ReadBook... | `0x0` |

## `ReadBook` 菜单资源 171

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | pop | `0x510` |
| 32815 | &nbsp;&nbsp;Lar&gest		Alt+1 | `0x0` |
| 32816 | &nbsp;&nbsp;&Larger		Alt+2 | `0x0` |
| 32817 | &nbsp;&nbsp;&Medium		Alt+3 | `0x0` |
| 32818 | &nbsp;&nbsp;&Smaller		Alt+4 | `0x0` |
| 32819 | &nbsp;&nbsp;Sm&allest		Alt+5 | `0x0` |

## `ReadBook` 菜单资源 186

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | Pop | `0xf10` |
| 57634 | &nbsp;&nbsp;复制(&C)	Ctrl+C | `0x0` |
| 32853 | &nbsp;&nbsp;局部编辑(&E)	Ctrl+E | `0x0` |
| 32927 | &nbsp;&nbsp;作为文件名(&Z) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 1008 | &nbsp;&nbsp;增加书签(&Q)	Ctrl+Q | `0x0` |
| 32899 | &nbsp;&nbsp;书签(&S)	Alt+F2 | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
|  | &nbsp;&nbsp;按序号次序打开 | `0x210` |
| 32845 | &nbsp;&nbsp;&nbsp;&nbsp;上一个文件(&F)	Ctrl+[ | `0x0` |
| 32846 | &nbsp;&nbsp;&nbsp;&nbsp;下一个文件(&N)	Ctrl+] | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32834 | &nbsp;&nbsp;全屏显示(&F)	Tab | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32773 | &nbsp;&nbsp;卷动(&P) | `0x0` |
| 32809 | &nbsp;&nbsp;鼠标控制(&M)	Ctrl+M | `0x0` |
|  | &nbsp;&nbsp;字体大小 | `0x510` |
| 32815 | &nbsp;&nbsp;&nbsp;&nbsp;最大(&G)		Alt+1 | `0x0` |
| 32816 | &nbsp;&nbsp;&nbsp;&nbsp;较大(&L)		Alt+2 | `0x0` |
| 32817 | &nbsp;&nbsp;&nbsp;&nbsp;中(&M)		Alt+3 | `0x0` |
| 32818 | &nbsp;&nbsp;&nbsp;&nbsp;较小(&S)		Alt+4 | `0x0` |
| 32819 | &nbsp;&nbsp;&nbsp;&nbsp;最小(&A)		Alt+5 | `0x0` |
| 32771 | &nbsp;&nbsp;配置(&O)	Alt+S | `0x0` |

## `ReadBook` 菜单资源 206

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | aaaa | `0x310` |
| 32832 | &nbsp;&nbsp;删除(&D) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32915 | &nbsp;&nbsp;属性(&P) | `0x0` |

## `ReadBook` 菜单资源 212

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | Pop | `0x410` |
| 32832 | &nbsp;&nbsp;删除(&D) | `0x0` |
| 32912 | &nbsp;&nbsp;改名(&N) | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 32916 | &nbsp;&nbsp;增加到书架(&A) | `0x0` |

## `ReadBook` 菜单资源 241

| 命令ID | 文本 | 状态 |
|---|---|---|
|  | HIDE | `0x410` |
| 32924 | &nbsp;&nbsp;恢复     ReadBOOK | `0x0` |
| 32926 | &nbsp;&nbsp;退出     ReadBOOK | `0x0` |
| 0 | &nbsp;&nbsp;(分隔线) | `0x803` |
| 57664 | &nbsp;&nbsp;关于     ReadBook... | `0x0` |
